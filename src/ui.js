// ─────────────────────────────────────────────────────────────────────────
// ui.js — 渲染辅助（仪表盘风 v4）
// ─────────────────────────────────────────────────────────────────────────

import { humanSize, humanMP } from './format.js';
import { DIM_META } from './scoring.js';
import { SAMPLE_LABELS } from './samples.js';
import { formatExif } from '../lib/exif.js';

const DIM_ICON = { sharpness: '🔍', exposure: '☀️', noise: '📡', contrast: '◐', colorCast: '🎨' };
const DIM_ORDER = ['sharpness', 'exposure', 'noise', 'contrast', 'colorCast'];

/** 综合分等级 → 颜色类 */
function overallClass(score) {
  return score >= 80 ? 'good' : score >= 55 ? 'fair' : 'bad';
}

/** 分析详情 HTML（条形图仪表盘） */
export function analyzeHTML(report, imageUrl) {
  const m = report.meta;
  const exifChips = (m.exif && formatExif(m.exif).length)
    ? formatExif(m.exif).slice(0, 4).map((e) => `<span class="chip chip--exif">${e.k} ${e.v}</span>`).join('')
    : '';

  const gauges = DIM_ORDER.map((k) => {
    const d = report.dims[k];
    const meta = DIM_META[k];
    const lv = d.level === 'good' ? 'good' : d.level === 'warn' ? 'warn' : (d.level === 'bad' ? 'bad' : '');
    return `<div class="gauge__row" data-dim="${k}">
      <div class="gauge__head">
        <span class="gauge__icon">${DIM_ICON[k]}</span>
        ${meta.label}
        <span class="gauge__formula">${meta.formula} · ${(meta.weight*100)|0}%</span>
      </div>
      <div class="gauge__val">${d.score}</div>
      <div class="gauge__bar-wrap"><div class="gauge__bar ${lv}" style="width:${d.score}%"></div></div>
      <div class="gauge__desc">${d.desc}</div>
    </div>`;
  }).join('');

  const oCls = overallClass(report.overall);

  return `
  <div class="detail">
    <div class="hero">
      <div class="hero__preview-wrap"><img class="hero__preview" src="${imageUrl}" alt="${m.fileName||''}" /></div>
      <div class="hero__meta">
        <span class="hero__name">${m.fileName || '未命名'}</span>
        <span class="chip">${m.format.name}</span>
        <span class="chip">${m.dimensions}</span>
        ${m.fileSize ? `<span class="chip">${humanSize(m.fileSize)}</span>` : ''}
      </div>
      ${exifChips ? `<div class="hero__exif-row">${exifChips}</div>` : ''}
    </div>

    <div class="overall">
      <div class="overall__num">
        <div class="overall__big ${oCls}">${report.overall}</div>
        <div class="overall__sub">/ 100</div>
      </div>
      <div class="overall__text">
        <div class="overall__verdict">${report.verdict}</div>
        <div class="overall__desc">${report.summary}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel__title">维度仪表盘</div>
      <div class="gauge">${gauges}</div>
    </div>

    <div class="panel">
      <div class="panel__title" style="justify-content:space-between">
        <span>直方图</span>
        <div class="seg" id="histo-seg">
          <button class="seg__btn is-active" data-mode="lum">亮度</button>
          <button class="seg__btn" data-mode="rgb">RGB</button>
        </div>
      </div>
      <div class="histo-wrap">
        <div class="histo" id="histo-canvas">${histoBars(report.meta.hist)}</div>
        <div class="histo__axis"><span>0（暗）</span><span>128</span><span>255（亮）</span></div>
      </div>
      ${m.exif && formatExif(m.exif).length ? exifDetailHTML(m.exif) : ''}
    </div>
  </div>
  `;
}

function exifDetailHTML(exif) {
  const rows = formatExif(exif).map((e) =>
    `<div class="exif__row"><span class="exif__k">${e.k}</span><span class="exif__v">${e.v}</span></div>`).join('');
  return `<details class="exif-detail"><summary>拍摄信息（EXIF）</summary><div class="exif__list">${rows}</div></details>`;
}

export function histoBars(hist) {
  const max = Math.max(...hist) || 1;
  return hist.map((c) => {
    const h = (c / max) * 100;
    const col = `hsl(${215 + (c/max)*20}, 70%, ${50 + (c/max)*15}%)`;
    return `<div class="histo__bar" style="height:${h}%;background:${col}"></div>`;
  }).join('');
}

export function histoBarsRGB(channels) {
  if (!channels) return '';
  const { r, g, b } = channels;
  const max = Math.max(...r, ...g, ...b) || 1;
  const cols = { r: 'rgba(255,80,80,0.55)', g: 'rgba(80,220,120,0.55)', b: 'rgba(80,140,255,0.55)' };
  let html = '';
  for (let v = 0; v < 256; v++) {
    html += `<div class="histo__grp">
      <div class="histo__bar histo__bar--rgb" style="height:${(r[v]/max)*100}%;background:${cols.r}"></div>
      <div class="histo__bar histo__bar--rgb" style="height:${(g[v]/max)*100}%;background:${cols.g}"></div>
      <div class="histo__bar histo__bar--rgb" style="height:${(b[v]/max)*100}%;background:${cols.b}"></div>
    </div>`;
  }
  return html;
}

/** 相册卡片 */
export function albumCardHTML(img) {
  const score = img.report ? img.report.overall : null;
  return `<div class="card" data-id="${img.id}">
    <div class="card__thumb-wrap"><img class="card__thumb" src="${img.thumbUrl}" alt="${img.name}" loading="lazy" /></div>
    ${score !== null ? `<div class="card__score">${score}</div>` : ''}
    <div class="card__meta">
      <div class="card__name">${img.name}</div>
      <div class="card__sub">${img.formatName} · ${humanMP(img.fullW, img.fullH)}</div>
    </div>
    <button class="card__del" data-del="${img.id}" aria-label="删除">×</button>
  </div>`;
}

/** 样本卡片 */
export function sampleCardHTML(s, report) {
  const truth = s.recipe.truth;
  const score = report ? report.overall : null;
  const label = SAMPLE_LABELS[s.recipe.key];
  return `<div class="card" data-sample="${s.idx}">
    <div class="card__thumb-wrap"><img class="card__thumb" src="${s.url}" alt="${label}" /></div>
    ${score !== null ? `<div class="card__score">${score}</div>` : ''}
    <div class="card__badge">${label}</div>
    <div class="card__meta">
      <div class="card__name">${label} #${s.recipe.variant}</div>
      <div class="card__sub">${truth.defect}</div>
    </div>
  </div>`;
}

/** 对比视图 */
function gaugeMini(dims, exclude = false) {
  return DIM_ORDER.map((k) => {
    const d = dims[k];
    const meta = DIM_META[k];
    const lv = d.level === 'good' ? 'good' : d.level === 'warn' ? 'warn' : (d.level === 'bad' ? 'bad' : '');
    return `<div class="gauge__row">
      <div class="gauge__head"><span class="gauge__icon">${DIM_ICON[k]}</span>${meta.label}</div>
      <div class="gauge__val">${d.score}</div>
      <div class="gauge__bar-wrap"><div class="gauge__bar ${lv}" style="width:${d.score}%"></div></div>
    </div>`;
  }).join('');
}

function deltaHTML(da, db) {
  return DIM_ORDER.map((k) => {
    const diff = db[k].score - da[k].score;
    const cls = diff > 0 ? 'pos' : diff < 0 ? 'neg' : '';
    const arrow = diff > 0 ? '▲' : diff < 0 ? '▼' : '＝';
    return `<div class="delta ${cls}">${arrow} ${Math.abs(diff)}</div>`;
  }).join('');
}

export function compareHTML(reportA, urlA, reportB, urlB) {
  const numCls = (s) => overallClass(s);
  return `
  <div class="cmp">
    <div class="cmp__row">
      <div class="cmp__side">
        <div class="cmp__thumb-wrap"><img class="cmp__thumb" src="${urlA}" alt="A"/></div>
        <div class="cmp__num ${numCls(reportA.overall)}">${reportA.overall}</div>
        <div class="cmp__name">${reportA.meta.fileName || 'A'}</div>
      </div>
      <div class="cmp__delta-col cmp__delta-head"><div>Δ</div></div>
      <div class="cmp__side">
        <div class="cmp__thumb-wrap"><img class="cmp__thumb" src="${urlB}" alt="B"/></div>
        <div class="cmp__num ${numCls(reportB.overall)}">${reportB.overall}</div>
        <div class="cmp__name">${reportB.meta.fileName || 'B'}</div>
      </div>
    </div>
    <div class="panel">
      <div class="panel__title">维度对比</div>
      <div class="cmp__dims">
        <div class="gauge">${gaugeMini(reportA.dims)}</div>
        <div class="cmp__delta-col">${deltaHTML(reportA.dims, reportB.dims)}</div>
        <div class="gauge">${gaugeMini(reportB.dims)}</div>
      </div>
    </div>
    <button class="btn btn--ghost" id="btn-compare-back" style="align-self:center">← 返回分析</button>
  </div>`;
}
