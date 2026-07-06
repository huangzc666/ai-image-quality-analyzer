// ─────────────────────────────────────────────────────────────────────────
// analyzer.js — 传统 CV 画质分析
//
// 全部在降采样后的 ImageData（RGBA Uint8ClampedArray）上计算。
// 各维度均返回：原始统计量 raw、子分 score(0-100)、等级 level、可读描述。
//
// 维度：
//   1. 清晰度 / 模糊  — Laplacian 方差 + 平均梯度
//   2. 曝光 / 亮度分布 — 直方图、过曝/欠曝比例、均值
//   3. 噪点估计       — 高频残差（中值滤波前后差异）Laplacian 高频能量
//   4. 对比度         — 亮度标准差 / 动态范围
//   5. 色偏           — R/G/B 均值偏离 + 灰世界假设（gray-world）
// ─────────────────────────────────────────────────────────────────────────

/**
 * @param {ImageData} img
 * @returns {object} 各维度原始统计 + 综合信息
 */
export function analyze(img) {
  const { data, width: W, height: H } = img;
  const N = W * H;

  // ── 提取亮度通道（感知加权，Rec.601 近似），并 R/G/B 均值 ──
  const gray = new Float32Array(N);
  const rArr = new Float32Array(N);
  const gArr = new Float32Array(N);
  const bArr = new Float32Array(N);
  let sumR = 0, sumG = 0, sumB = 0, sumL = 0;
  const hist = new Array(256).fill(0); // 亮度直方图
  const histR = new Array(256).fill(0);
  const histG = new Array(256).fill(0);
  const histB = new Array(256).fill(0);

  for (let i = 0; i < N; i++) {
    const o = i * 4;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    rArr[i] = r; gArr[i] = g; bArr[i] = b;
    const l = 0.299 * r + 0.587 * g + 0.114 * b; // Rec.601 luma
    gray[i] = l;
    sumR += r; sumG += g; sumB += b; sumL += l;
    hist[Math.round(l)]++;
    histR[r]++; histG[g]++; histB[b]++;
  }
  const meanR = sumR / N, meanG = sumG / N, meanB = sumB / N;
  const meanL = sumL / N;

  // ── 1. 清晰度：Laplacian 方差 ──
  // Laplacian 核 [0 1 0; 1 -4 1; 0 1 0] 卷积，方差越大越清晰
  let lapSum = 0, lapSqSum = 0, lapCount = 0;
  // 平均梯度（Sobel 幅值均值）作为辅助
  let gradSum = 0, gradCount = 0;

  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const c = gray[i];
      const lap = (gray[i - W] + gray[i + W] + gray[i - 1] + gray[i + 1]) - 4 * c;
      lapSum += lap; lapSqSum += lap * lap; lapCount++;

      const gx = gray[i + 1] - gray[i - 1];
      const gy = gray[i + W] - gray[i - W];
      gradSum += Math.sqrt(gx * gx + gy * gy);
      gradCount++;
    }
  }
  const lapMean = lapCount ? lapSum / lapCount : 0;
  const lapVar = lapCount ? lapSqSum / lapCount - lapMean * lapMean : 0;
  const laplacianVariance = Math.max(0, lapVar);
  const meanGradient = gradCount ? gradSum / gradCount : 0;

  // ── 2. 曝光 / 亮度分布 ──
  // 过曝/欠曝比例（阈值 245 / 10），近黑近白比例
  let overExp = 0, underExp = 0, nearWhite = 0, nearBlack = 0;
  for (let v = 0; v < 256; v++) {
    const c = hist[v];
    if (v >= 245) overExp += c;
    if (v <= 10) underExp += c;
    if (v >= 230) nearWhite += c;
    if (v <= 25) nearBlack += c;
  }
  const overExpRatio = overExp / N;
  const underExpRatio = underExp / N;

  // 直方图统计：标准差（对比度相关）、偏度（曝光倾向）
  let varL = 0;
  for (let v = 0; v < 256; v++) varL += hist[v] * (v - meanL) ** 2;
  const stdL = Math.sqrt(varL / N);

  // ── 3. 噪点估计：高频残差能量 ──
  // 思路：3x3 中值滤波去除弱边缘后的高频 = 噪声主体。
  // 为省算力，用 3x3 box 平滑后残差能量近似（box 等价低通）。
  // noise = mean(|gray - boxSmooth(gray)|)
  let noiseSum = 0, noiseCount = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const avg = (gray[i - W - 1] + gray[i - W] + gray[i - W + 1] +
                   gray[i - 1] + gray[i] + gray[i + 1] +
                   gray[i + W - 1] + gray[i + W] + gray[i + W + 1]) / 9;
      noiseSum += Math.abs(gray[i] - avg);
      noiseCount++;
    }
  }
  const noiseLevel = noiseCount ? noiseSum / noiseCount : 0; // 0..~50

  // ── 4. 对比度：亮度标准差归一化 ──
  // contrast = stdL / 128 (理想中灰附近最大动态范围时 ≈ 1)
  const contrast = stdL / 128;
  // 动态范围（5%-95% 分位）
  const dr = dynamicRange(hist, N);

  // ── 5. 色偏：灰世界假设 + 通道失衡 ──
  // gray-world: 理想无偏时 meanR ≈ meanG ≈ meanB
  const grayWorldMean = (meanR + meanG + meanB) / 3;
  const castR = (meanR - grayWorldMean) / (grayWorldMean + 1);
  const castG = (meanG - grayWorldMean) / (grayWorldMean + 1);
  const castB = (meanB - grayWorldMean) / (grayWorldMean + 1);
  // 色偏强度 = max|通道相对偏离|
  const colorCastMag = Math.max(Math.abs(castR), Math.abs(castG), Math.abs(castB));
  let colorCastHue = 'none';
  if (colorCastMag > 0.03) {
    // 判定主偏色方向
    if (castB > castR && castB > castG) colorCastHue = 'blue';
    else if (castR > castG && castR > castB) colorCastHue = colorCastHue = (meanR > meanB + 8 ? 'red/warm' : 'magenta');
    else if (castG > castR && castG > castB) colorCastHue = 'green';
    else colorCastHue = 'mixed';
  }

  return {
    meta: { width: W, height: H, pixels: N },
    sharpness: { laplacianVariance, meanGradient },
    exposure: { meanL, stdL, overExpRatio, underExpRatio, nearWhiteRatio: nearWhite / N, nearBlackRatio: nearBlack / N, hist },
    channels: { r: histR, g: histG, b: histB },
    noise: { noiseLevel },
    contrast: { stdL, contrast, dynamicRange: dr },
    colorCast: { meanR, meanG, meanB, colorCastMag, colorCastHue, castR, castG, castB },
  };
}

/** 计算直方图 5% / 95% 分位（动态范围近似） */
function dynamicRange(hist, N) {
  const p5 = N * 0.05, p95 = N * 0.95;
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= p5) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= p95) { hi = v; break; } }
  return { lo, hi, range: hi - lo };
}
