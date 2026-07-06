// ─────────────────────────────────────────────────────────────────────────
// main.js — 应用主入口：tab 切换、相册、分析、样本、文档
// ─────────────────────────────────────────────────────────────────────────

import { decodeImage, MAX_ANALYSIS_PIXELS } from './decoder.js';
import { analyzeAsync } from './worker-pool.js';
import { buildReport } from './scoring.js';
import { detectFormat, formatInfo, humanSize, humanMP } from './format.js';
import { heicToJpeg } from '../lib/heic-decode.js';
import * as db from './db.js';
import { generateSamples, SAMPLE_RECIPES, SAMPLE_LABELS } from './samples.js';
import { baseDocsHTML, comparisonHTML } from './docs.js';
import { albumCardHTML, analyzeHTML, sampleCardHTML, compareHTML, histoBars, histoBarsRGB } from './ui.js';

const state = {
  images: [],
  samples: [],
  sampleReports: new Map(),
  docsWithComparison: false,
  compareFirst: null,
  currentAnalyze: null, // {report, url}
  screenStack: ['home'], // 主从导航栈
};

// ────────────── 启动 ──────────────
(async function init() {
  bindGlobal();
  await refreshAlbum();
  await refreshSamplesUI();
  renderDocs();
})();

// ────────────── 主从导航 ──────────────
const SCREENS = ['home', 'detail', 'samples', 'docs'];
function showScreen(name) {
  SCREENS.forEach((s) => document.getElementById(`screen-${s}`).classList.toggle('is-active', s === name));
  const top = state.screenStack[state.screenStack.length - 1];
  if (name === 'home') state.screenStack = ['home'];
  else if (!state.screenStack.includes(name)) state.screenStack.push(name);
  // detail 标题
  if (name === 'samples') {}
}
function back() {
  state.screenStack.pop();
  const prev = state.screenStack[state.screenStack.length - 1] || 'home';
  if (!state.screenStack.length) state.screenStack = ['home'];
  SCREENS.forEach((s) => document.getElementById(`screen-${s}`).classList.toggle('is-active', s === prev));
}

function bindGlobal() {
  const input = document.getElementById('file-input');
  document.getElementById('btn-pick').onclick = () => { input.removeAttribute('multiple'); input.click(); };
  document.getElementById('btn-pick-multi').onclick = () => { input.setAttribute('multiple', ''); input.click(); };
  input.onchange = onFilesPicked;
  document.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { input.removeAttribute('multiple'); input.click(); }));

  document.getElementById('btn-clear').onclick = async () => {
    if (!state.images.length) return;
    if (!confirm(`确认清空相册（${state.images.length} 张）？`)) return;
    await db.clearAll();
    await refreshAlbum();
    toast('已清空相册');
  };

  // 主从导航按钮
  document.getElementById('btn-samples').onclick = () => showScreen('samples');
  document.getElementById('btn-docs').onclick = () => { renderDocs(); showScreen('docs'); };
  document.getElementById('btn-back').onclick = back;
  document.getElementById('btn-samples-back').onclick = back;
  document.getElementById('btn-docs-back').onclick = back;
  document.getElementById('btn-compare-top').onclick = onCompareTop;

  // 样本
  document.getElementById('btn-gen-samples').onclick = onGenerateSamples;
  document.getElementById('btn-gen-clear').onclick = onClearSamples;

  // modal/lightbox
  document.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', closeAll));

  // 事件委托
  document.getElementById('album-grid').addEventListener('click', onAlbumGridClick);
  document.getElementById('samples-grid').addEventListener('click', onSamplesGridClick);
  document.getElementById('detail-content').addEventListener('click', onDetailContentClick);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') back(); });
}

function onCompareTop() {
  if (!state.currentAnalyze) return;
  state.compareFirst = state.currentAnalyze;
  toast('已选第一张，回到相册点第二张对比');
  state.screenStack = ['home'];
  showScreen('home');
}

// ────────────── 相册 ──────────────
async function refreshAlbum() {
  state.images = await db.getAllImages();
  const grid = document.getElementById('album-grid');
  const empty = document.getElementById('album-empty');
  const dash = document.getElementById('dash');
  const n = state.images.length;
  if (!n) {
    grid.innerHTML = '';
    empty.style.display = '';
    dash.style.display = 'none';
    return;
  }
  empty.style.display = 'none';
  dash.style.display = '';
  const scored = state.images.filter((x) => x.report);
  const scores = scored.map((x) => x.report.overall);
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const best = scores.length ? Math.max(...scores) : null;
  const fmts = new Set(state.images.map((x) => x.format)).size;
  document.getElementById('stat-total').textContent = n;
  document.getElementById('stat-avg').textContent = avg ?? '—';
  document.getElementById('stat-best').textContent = best ?? '—';
  document.getElementById('stat-formats').textContent = fmts;
  grid.innerHTML = state.images.map(albumCardHTML).join('');
}

async function onFilesPicked(e) {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  if (!files.length) return;
  const supported = files.filter((f) => /image\/(jpeg|png|webp|heic|heif)/.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
  if (supported.length < files.length) toast(`已过滤 ${files.length - supported.length} 个不支持的文件`);
  if (!supported.length) return;

  toast(`正在导入 ${supported.length} 张…`);
  let ok = 0;
  for (const file of supported) {
    try {
      await importOne(file);
      ok++;
    } catch (err) {
      console.error(err);
      toast(`「${file.name}」导入失败：${err.message}`);
    }
  }
  await refreshAlbum();
  toast(`已导入 ${ok}/${supported.length} 张`);
}

async function importOne(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const fmtKey = detectFormat(buf);
  const info = formatInfo(fmtKey);
  if (fmtKey === 'unknown') throw new Error(`不支持的格式 (${fmtKey})`);

  // 生成缩略图 + 分析
  const { url: thumbUrl, w: tw, h: th } = await makeThumbSafe(file, fmtKey);
  const decoded = await decodeImage(file);
  const stats = await analyzeAsync(decoded.imageData);
  const report = buildReport(stats, info, file.name, decoded.exif);
  report.meta.fileName = file.name;
  report.meta.fileSize = file.size;
  report.meta.fullDimensions = `${decoded.fullW}×${decoded.fullH}`;

  await db.addImage({
    name: file.name,
    size: file.size,
    format: fmtKey,
    formatName: info.name,
    addedAt: Date.now(),
    thumbUrl,
    fullBlob: file,
    fullW: decoded.fullW,
    fullH: decoded.fullH,
    exif: decoded.exif,
    report,
  });
}

// 缩略图（避免循环依赖 decoder.makeThumb，内联简单实现）
async function makeThumbSafe(file, fmtKey, side = 256) {
  let source = file;
  if (fmtKey === 'heic') source = await heicToJpeg(file);
  const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return { url: canvas.toDataURL('image/jpeg', 0.78), w, h };
}

async function onAlbumGridClick(e) {
  const del = e.target.closest('[data-del]');
  if (del) {
    e.stopPropagation();
    const id = +del.dataset.del;
    await db.deleteImage(id);
    await refreshAlbum();
    toast('已删除');
    return;
  }
  const card = e.target.closest('[data-id]');
  if (!card) return;
  const id = +card.dataset.id;

  // 对比模式：选择第二张
  if (state.compareFirst) {
    const img = state.images.find((x) => x.id === id) || await db.getImage(id);
    if (!img) return;
    await ensureReport(img);
    let urlB = img.thumbUrl;
    try { urlB = await previewUrlFor(img); } catch {}
    document.getElementById('detail-title').textContent = '对比';
    document.getElementById('detail-content').innerHTML = compareHTML(state.compareFirst.report, state.compareFirst.url, img.report, urlB);
    state.compareFirst = null;
    showScreen('detail');
    return;
  }

  await showAnalyze(id);
}

/** 确保相册图有 report（对比模式复用） */
async function ensureReport(img) {
  if (img.report) return;
  const decoded = await decodeImage(img.fullBlob);
  const stats = await analyzeAsync(decoded.imageData);
  img.report = buildReport(stats, formatInfo(img.format), img.name, decoded.exif || img.exif);
  img.report.meta.fileName = img.name; img.report.meta.fileSize = img.size;
  img.report.meta.fullDimensions = `${decoded.fullW}×${decoded.fullH}`;
  await db.updateImage(img.id, { report: img.report, exif: decoded.exif || img.exif });
}

/** 为相册图生成预览 URL（大图用缩略图，小图用降采样原图） */
async function previewUrlFor(img) {
  const fullMP = img.fullW * img.fullH;
  if (fullMP >= 8_000_000) return img.thumbUrl;
  const source = img.format === 'heic' ? await heicToJpeg(img.fullBlob) : img.fullBlob;
  const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const cx = c.getContext('2d'); cx.imageSmoothingQuality = 'high';
  cx.drawImage(bitmap, 0, 0, w, h); bitmap.close?.();
  return c.toDataURL('image/jpeg', 0.9);
}

// ────────────── 分析视图 ──────────────
async function showAnalyze(id) {
  const img = state.images.find((x) => x.id === id) || await db.getImage(id);
  if (!img) return;
  showScreen('detail');
  const content = document.getElementById('detail-content');
  document.getElementById('detail-title').textContent = img.name || '分析';
  content.innerHTML = `<div class="loading"><div class="spinner"></div><div>加载中…</div></div>`;

  // 预览 URL
  let previewUrl = img.thumbUrl;
  const fullMP = img.fullW * img.fullH;
  if (fullMP < 8_000_000) {
    try {
      const source = img.format === 'heic' ? await heicToJpeg(img.fullBlob) : img.fullBlob;
      const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
      const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
      const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const cx = c.getContext('2d'); cx.imageSmoothingQuality = 'high';
      cx.drawImage(bitmap, 0, 0, w, h); bitmap.close?.();
      previewUrl = c.toDataURL('image/jpeg', 0.9);
    } catch { previewUrl = img.thumbUrl; }
  }

  let report = img.report;
  if (!report) {
    const decoded = await decodeImage(img.fullBlob);
    const stats = await analyzeAsync(decoded.imageData);
    report = buildReport(stats, formatInfo(img.format), img.name, decoded.exif || img.exif);
    report.meta.fileName = img.name; report.meta.fileSize = img.size;
    report.meta.fullDimensions = `${decoded.fullW}×${decoded.fullH}`;
    await db.updateImage(img.id, { report, exif: decoded.exif || img.exif });
    img.report = report;
  }
  content.innerHTML = analyzeHTML(report, previewUrl);
  state.currentAnalyze = { report, url: previewUrl };
}

// ────────────── 详情屏内交互（直方图切换 / 返回分析）──────────────
function onDetailContentClick(e) {
  const segBtn = e.target.closest('[data-mode]');
  if (segBtn) {
    const mode = segBtn.dataset.mode;
    document.querySelectorAll('#histo-seg .seg__btn').forEach((b) => b.classList.toggle('is-active', b === segBtn));
    const canvas = document.getElementById('histo-canvas');
    if (!canvas || !state.currentAnalyze) return;
    canvas.innerHTML = mode === 'rgb'
      ? histoBarsRGB(state.currentAnalyze.report.meta.channels)
      : histoBars(state.currentAnalyze.report.meta.hist);
    canvas.classList.toggle('histo--rgb', mode === 'rgb');
    return;
  }
  if (e.target.closest('#btn-compare-back')) {
    if (state.currentAnalyze) {
      document.getElementById('detail-title').textContent = state.currentAnalyze.report.meta.fileName || '分析';
      document.getElementById('detail-content').innerHTML = analyzeHTML(state.currentAnalyze.report, state.currentAnalyze.url);
    }
  }
}

// ────────────── 样本 ──────────────
async function refreshSamplesUI() {
  const grid = document.getElementById('samples-grid');
  const info = document.getElementById('samples-info');
  if (!state.samples.length) {
    grid.innerHTML = '';
    info.textContent = '尚未生成';
    const sub = document.getElementById('sample-entry-sub');
    if (sub) sub.textContent = '点此生成对比样本 · 验证评分准确性';
    return;
  }
  info.textContent = `${state.samples.length} 张`;
  const sub = document.getElementById('sample-entry-sub');
  if (sub) sub.textContent = `已生成 ${state.samples.length} 张 · 覆盖 6 类缺陷`;
  grid.innerHTML = state.samples.map((s, i) => sampleCardHTML({ ...s, idx: i }, state.sampleReports.get(i))).join('');
}

async function onGenerateSamples() {
  const t0 = performance.now();
  const gen = generateSamples();
  state.samples = gen.map((s, i) => ({ ...s, idx: i }));
  state.sampleReports.clear();
  // 立即对所有样本分析（Web Worker，不卡 UI）
  for (let i = 0; i < state.samples.length; i++) {
    const s = state.samples[i];
    const stats = await analyzeAsync(s.imageData);
    const report = buildReport(stats, formatInfo('png'), `${SAMPLE_LABELS[s.recipe.key]}#${s.recipe.variant}`);
    report.meta.fileName = `${SAMPLE_LABELS[s.recipe.key]} #${s.recipe.variant}`;
    report.meta.fullDimensions = `${s.imageData.width}×${s.imageData.height}`;
    state.sampleReports.set(i, report);
  }
  const ms = (performance.now() - t0).toFixed(0);
  refreshSamplesUI();
  state.docsWithComparison = false;
  if (state.screenStack[state.screenStack.length - 1] === 'docs') renderDocs();
  toast(`已生成并分析 ${state.samples.length} 张样本（${ms}ms）`);
}

function onClearSamples() {
  if (!state.samples.length) return;
  state.samples = [];
  state.sampleReports.clear();
  refreshSamplesUI();
  state.docsWithComparison = false;
  if (state.screenStack[state.screenStack.length - 1] === 'docs') renderDocs();
  toast('已清除样本');
}

async function onSamplesGridClick(e) {
  const card = e.target.closest('[data-sample]');
  if (!card) return;
  const idx = +card.dataset.sample;
  const s = state.samples[idx];
  if (!s) return;
  const report = state.sampleReports.get(idx);
  document.getElementById('detail-title').textContent = `${SAMPLE_LABELS[s.recipe.key]} #${s.recipe.variant}`;
  document.getElementById('detail-content').innerHTML = analyzeHTML(report, s.url);
  state.currentAnalyze = { report, url: s.url };
  showScreen('detail');
}

// ────────────── 文档 ──────────────
function renderDocs() {
  const el = document.getElementById('docs-content');
  if (state.docsWithComparison || !state.samples.length) {
    // 无样本时仍渲染基础文档 + 空对比提示
    if (!state.samples.length) {
      el.innerHTML = baseDocsHTML() + comparisonHTML([], new Map());
    }
    return;
  }
  const reportMap = new Map();
  state.samples.forEach((s, i) => reportMap.set(s, state.sampleReports.get(i)));
  el.innerHTML = baseDocsHTML() + comparisonHTML(state.samples, reportMap);
  state.docsWithComparison = true;
}

// ────────────── 工具：toast / modal / lightbox ──────────────
let toastTimer;
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}
function openModal(id) { document.getElementById(id).hidden = false; }
function closeAll() {
  document.getElementById('help-modal').hidden = true;
  document.getElementById('lightbox').hidden = true;
}

// 暴露 toast 给其它模块
window.__toast = toast;
