// ─────────────────────────────────────────────────────────────────────────
// scoring.js — 原始统计量 → 子分(0-100) + 可读描述 + 综合评分
//
// 评分思路：每个维度用一个分段映射把物理量压到 0-100，再用固定权重加权。
// 阈值均来自经验，文档中标注来源与局限性。
// ─────────────────────────────────────────────────────────────────────────

import { humanMP } from './format.js';

/** 分段线性映射：把 value 经 [[x0,y0],[x1,y1],...] 锚点映射到 0-100，钳位 */
function piecewise(value, anchors) {
  if (value <= anchors[0][0]) return clamp(anchors[0][1]);
  for (let i = 1; i < anchors.length; i++) {
    const [x0, y0] = anchors[i - 1], [x1, y1] = anchors[i];
    if (value <= x1) {
      const t = (value - x0) / (x1 - x0);
      return clamp(y0 + t * (y1 - y0));
    }
  }
  return clamp(anchors[anchors.length - 1][1]);
}
function clamp(v) { return Math.max(0, Math.min(100, Math.round(v))); }
function levelOf(score) {
  if (score >= 80) return 'good';
  if (score >= 60) return 'fair';
  if (score >= 40) return 'warn';
  return 'bad';
}
const LEVEL_LABEL = { good: '优秀', fair: '良好', warn: '一般', bad: '较差' };

// ── 各维度评分 ──

// 清晰度：Laplacian 方差。经验阈值（在 ~2MP 降采样图上标定）：
//   <15 严重模糊, 40 模糊边界, 120 清晰边界, 500+ 极锐
function scoreSharpness(s) {
  const lv = s.laplacianVariance;
  const score = piecewise(lv, [[0, 0], [15, 18], [40, 48], [120, 82], [500, 97], [1500, 100]]);
  let desc;
  if (lv < 15) desc = `严重模糊（Laplacian 方差 ${lv.toFixed(0)}），主体轮廓难以分辨`;
  else if (lv < 40) desc = `轻度模糊（${lv.toFixed(0)}），细节发软`;
  else if (lv < 120) desc = `清晰度尚可（${lv.toFixed(0)}），中等细节`;
  else if (lv < 500) desc = `清晰（${lv.toFixed(0)}），细节丰富`;
  else desc = `非常锐利（${lv.toFixed(0)}）`;
  return { score, level: levelOf(score), raw: { laplacianVariance: lv, meanGradient: s.meanGradient }, desc };
}

// 曝光：以均值偏离中灰 + 过/欠曝比例综合
function scoreExposure(e) {
  const m = e.meanL;
  // 均值理想区间 90~170；偏离扣分
  const meanScore = piecewise(m, [[0, 5], [40, 40], [90, 95], [128, 100], [170, 95], [210, 45], [255, 8]]);
  // 过曝比例惩罚（>3% 开始扣，>15% 严重）
  const overPenalty = piecewise(e.overExpRatio, [[0, 0], [0.03, 5], [0.10, 25], [0.25, 50], [0.5, 70]]);
  const underPenalty = piecewise(e.underExpRatio, [[0, 0], [0.03, 5], [0.10, 25], [0.25, 50], [0.5, 70]]);
  const score = clamp(meanScore - overPenalty - underPenalty);

  let desc;
  if (m < 80) desc = `欠曝（均值 ${m.toFixed(0)}/255），整体偏暗`;
  else if (m > 185) desc = `过曝（均值 ${m.toFixed(0)}/255），高光溢出`;
  else if (e.overExpRatio > 0.10) desc = `曝光基本正常但高光溢出 ${ (e.overExpRatio*100).toFixed(0) }%`;
  else if (e.underExpRatio > 0.10) desc = `曝光基本正常但暗部死黑 ${ (e.underExpRatio*100).toFixed(0) }%`;
  else desc = `曝光正常（均值 ${m.toFixed(0)}/255）`;
  return { score, level: levelOf(score), raw: { meanL: m, overExpRatio: e.overExpRatio, underExpRatio: e.underExpRatio }, desc };
}

// 噪点：高频残差。经验 <2.5 安静, 4 中等, 7 明显, 12+ 严重
function scoreNoise(n) {
  const nl = n.noiseLevel;
  const score = piecewise(nl, [[0, 100], [2.5, 92], [4, 75], [7, 55], [12, 30], [20, 10]]);
  let desc;
  if (nl < 2.5) desc = `画面干净（残差 ${nl.toFixed(1)}）`;
  else if (nl < 4) desc = `轻微噪点（${nl.toFixed(1)}）`;
  else if (nl < 7) desc = `中等噪点（${nl.toFixed(1)}）`;
  else if (nl < 12) desc = `噪点明显（${nl.toFixed(1)}）`;
  else desc = `噪点严重（${nl.toFixed(1)}）`;
  return { score, level: levelOf(score), raw: { noiseLevel: nl }, desc };
}

// 对比度：stdL 理想 45~75；过低发灰，过高生硬
function scoreContrast(c) {
  const s = c.stdL;
  const score = piecewise(s, [[0, 5], [15, 45], [35, 80], [55, 100], [75, 92], [95, 70], [120, 50]]);
  let desc;
  if (s < 15) desc = `对比度过低（σ=${s.toFixed(0)}），画面发灰`;
  else if (s < 35) desc = `对比度偏柔和（σ=${s.toFixed(0)}）`;
  else if (s < 75) desc = `对比度适中（σ=${s.toFixed(0)}）`;
  else if (s < 95) desc = `对比度偏高（σ=${s.toFixed(0)}）`;
  else desc = `对比度过高（σ=${s.toFixed(0)}），层次损失`;
  return { score, level: levelOf(score), raw: { stdL: s, dynamicRange: c.dynamicRange.range }, desc };
}

// 色偏：灰世界偏离
function scoreColorCast(cc) {
  const mag = cc.colorCastMag;
  const score = piecewise(mag, [[0, 100], [0.03, 92], [0.06, 80], [0.10, 60], [0.18, 35], [0.30, 15]]);
  const hueCN = { none: '无明显', blue: '偏冷蓝', 'red/warm': '偏暖红', magenta: '偏品红', green: '偏绿', mixed: '混合偏色' };
  let desc;
  if (mag < 0.03) desc = `色彩平衡良好（偏离 ${(mag*100).toFixed(1)}%）`;
  else if (mag < 0.06) desc = `轻微${hueCN[cc.colorCastHue]}（${(mag*100).toFixed(1)}%）`;
  else if (mag < 0.10) desc = `轻度${hueCN[cc.colorCastHue]}（${(mag*100).toFixed(1)}%）`;
  else if (mag < 0.18) desc = `明显${hueCN[cc.colorCastHue]}（${(mag*100).toFixed(1)}%）`;
  else desc = `严重${hueCN[cc.colorCastHue]}（${(mag*100).toFixed(1)}%）`;
  return { score, level: levelOf(score), raw: { colorCastMag: mag, colorCastHue: cc.colorCastHue }, desc };
}

// ── 综合评分（权重）──
const WEIGHTS = {
  sharpness: 0.34,
  exposure: 0.24,
  noise: 0.16,
  contrast: 0.12,
  colorCast: 0.14,
};

export function buildReport(stats, formatInfo, fileName, exif = null) {
  const sharpness = scoreSharpness(stats.sharpness);
  const exposure = scoreExposure(stats.exposure);
  const noise = scoreNoise(stats.noise);
  const contrast = scoreContrast(stats.contrast);
  const colorCast = scoreColorCast(stats.colorCast);

  const dims = { sharpness, exposure, noise, contrast, colorCast };

  // 用 EXIF ISO 上下文补充噪点说明：高 ISO 时噪点属合理范围（缓解噪点估计局限）
  if (exif && exif.iso && exif.iso >= 1600 && noise.score < 65) {
    noise.desc += `（EXIF ISO ${exif.iso} 较高，噪点属合理范围）`;
  }
  const overall = Math.round(
    sharpness.score * WEIGHTS.sharpness +
    exposure.score * WEIGHTS.exposure +
    noise.score * WEIGHTS.noise +
    contrast.score * WEIGHTS.contrast +
    colorCast.score * WEIGHTS.colorCast
  );

  // 综合评价：挑出最差维度作为主要问题。
  // 优先级：曝光失准（过/欠曝）优先报告（更影响可用性）；否则取子分最低维度。
  const order = ['exposure', 'sharpness', 'noise', 'colorCast', 'contrast'];
  const exposureBad = dims.exposure.score < 70 &&
    (dims.exposure.raw.overExpRatio > 0.04 || dims.exposure.raw.underExpRatio > 0.04 ||
      dims.exposure.raw.meanL < 70 || dims.exposure.raw.meanL > 195);
  let worst = exposureBad
    ? { k: 'exposure', ...dims.exposure }
    : order.map((k) => ({ k, ...dims[k] })).sort((a, b) => a.score - b.score)[0];
  let verdict;
  if (overall >= 85) verdict = '画质优秀';
  else if (overall >= 72) verdict = '画质良好';
  else if (overall >= 55) verdict = '画质一般';
  else if (overall >= 38) verdict = '画质较差';
  else verdict = '画质很差';

  const issue = worst.score < 65 ? `主要问题：${worst.desc}` : '无明显短板';
  const summary = `${verdict}。${issue}。`;

  return {
    overall, verdict,
    summary,
    dims,
    weights: WEIGHTS,
    meta: {
      fileName,
      format: formatInfo,
      dimensions: `${stats.meta.width}×${stats.meta.height}`,
      fullDimensions: `${stats.meta.width}×${stats.meta.height}`, // analysis size
      mp: humanMP(stats.meta.width, stats.meta.height),
      hist: stats.exposure.hist,
      channels: stats.channels,
      exif,
    },
  };
}

export const DIM_META = {
  sharpness: { label: '清晰度', short: '锐度', formula: 'Laplacian 方差', weight: WEIGHTS.sharpness },
  exposure:  { label: '曝光',   short: '曝光', formula: '亮度均值 + 过/欠曝比', weight: WEIGHTS.exposure },
  noise:     { label: '噪点',   short: '噪点', formula: '高频残差能量', weight: WEIGHTS.noise },
  contrast:  { label: '对比度', short: '对比', formula: '亮度标准差', weight: WEIGHTS.contrast },
  colorCast: { label: '色偏',   short: '色偏', formula: '灰世界假设', weight: WEIGHTS.colorCast },
};
