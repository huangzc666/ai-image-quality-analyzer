#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────
// smoke-check.mjs — 项目级冒烟检查（Stop hook + /smoke skill 共用）
// 验证：所有 JS 语法、核心算法逻辑、两个反例复现、样本可生成
// 任何一步失败用非零退出码 + 红字提示（hook 据此决定是否提醒）。
// ─────────────────────────────────────────────────────────────────────────
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = '/home/ts/Documents/AI_demo';
const RED = '\x1b[31m', GRN = '\x1b[32m', YLW = '\x1b[33m', DIM = '\x1b[2m', RST = '\x1b[0m';
let failures = 0;
const log = (m) => console.log(m);
const ok = (m) => console.log(`${GRN}✓${RST} ${m}`);
const bad = (m) => { console.log(`${RED}✗${RST} ${m}`); failures++; };
const warn = (m) => console.log(`${YLW}!${RST} ${m}`);

// ── 1. 语法检查所有 JS ──
log(`${DIM}── 1. 语法检查 ─${RST}`);
const files = [
  ...['analyzer','analyzer.worker','worker-pool','decoder','scoring','db','ui','samples','docs','format','main'].map(n => `src/${n}.js`),
  'lib/heic-decode.js', 'lib/exif.js', 'sw.js',
];
for (const f of files) {
  const r = spawnSync('node', ['--check', `${ROOT}/${f}`]);
  if (r.status !== 0) bad(`${f}: ${r.stderr.toString().split('\n')[0]}`);
}
if (!failures) ok(`全部 ${files.length} 个 JS 模块语法通过`);

// ── 2. 模拟浏览器 API，跑核心算法 ──
log(`${DIM}── 2. 核心算法 + 反例复现 ─${RST}`);
globalThis.ImageData = class { constructor(d,w,h){ this.data=d; this.width=w; this.height=h; } };
globalThis.document = { createElement: () => ({ getContext: () => ({ putImageData(){}, toDataURL(){return 'data:,';} }), toDataURL(){return 'data:,';} }) };
globalThis.performance = { now: () => Date.now() };

try {
  const { generateSamples, SAMPLE_LABELS } = await import(pathToFileURL(`${ROOT}/src/samples.js`).href);
  const { analyze } = await import(pathToFileURL(`${ROOT}/src/analyzer.js`).href);
  const { buildReport } = await import(pathToFileURL(`${ROOT}/src/scoring.js`).href);
  const { formatInfo } = await import(pathToFileURL(`${ROOT}/src/format.js`).href);

  const samples = generateSamples();
  ok(`生成 ${samples.length} 张样本`);

  let noiseIssue = false, sunsetIssue = false, channelsOk = true;
  for (const s of samples) {
    const st = analyze(s.imageData);
    const rep = buildReport(st, formatInfo('png'), SAMPLE_LABELS[s.recipe.key]);
    const t = s.recipe.truth.type;
    if (t === '噪点' && rep.dims.sharpness.score >= 80) noiseIssue = true;
    if (t === '日落' && rep.dims.colorCast.score < 60) sunsetIssue = true;
    if (!rep.meta.channels || !rep.meta.channels.r) channelsOk = false;
  }
  noiseIssue ? ok('反例一（噪点→清晰度虚高）复现') : bad('反例一未复现');
  sunsetIssue ? ok('反例二（日落→色偏误判）复现') : bad('反例二未复现');
  channelsOk ? ok('RGB 通道直方图数据正常') : bad('RGB 通道数据缺失');
} catch (e) {
  bad(`算法执行报错: ${e.message}`);
}

// ── 3. 本地服务器资源检查（可选，不连不上不报错）──
log(`${DIM}── 3. 服务器资源 ─${RST}`);
const probe = spawnSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', 'http://localhost:8765/index.html'], { timeout: 3000 });
const code = probe.stdout.toString().trim();
if (code === '200') ok('本地服务器在跑，index.html 200');
else warn(`服务器未运行或不可达（HTTP ${code || '无响应'}）—— /smoke 时会自动启动`);

// ── 汇总 ──
log('');
if (failures) {
  console.log(`${RED}✗ 冒烟检查失败：${failures} 项${RST}`);
  process.exit(1);
}
console.log(`${GRN}✓ 冒烟检查全部通过${RST}`);
