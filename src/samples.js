// ─────────────────────────────────────────────────────────────────────────
// samples.js — 程序化生成带已知缺陷真值的测试样本
//
// 基底：用程序化合成"风景"图（渐变天空 + 山 + 细节纹理 + 渐变近景），
// 保证有边缘、纹理、亮暗区——这样 Laplacian/直方图/噪点统计才有意义。
// 然后施加可控缺陷：模糊(高斯卷积)/过曝/欠曝/高斯噪声/清晰(基准)。
//
// 每张图带 groundTruth 描述，用于和算法评分对比，含反例。
// ─────────────────────────────────────────────────────────────────────────

const S = 768; // 样本边长（正方形，足够触发统计且秒级生成）

/** 灰世界白平衡校正：让三通道均值相等，保证「清晰」基准样本被判为无色偏。
 *  这样色偏列才有诊断意义，而非对所有样本恒报「偏绿」。 */
function grayWorldBalance(img) {
  const { data, w, h } = img;
  const N = w * h;
  let sR = 0, sG = 0, sB = 0;
  for (let i = 0; i < data.length; i += 4) { sR += data[i]; sG += data[i+1]; sB += data[i+2]; }
  const mR = sR / N, mG = sG / N, mB = sB / N;
  const gray = (mR + mG + mB) / 3;
  const kR = gray / (mR + 1), kG = gray / (mG + 1), kB = gray / (mB + 1);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = clamp255(data[i] * kR);
    data[i+1] = clamp255(data[i+1] * kG);
    data[i+2] = clamp255(data[i+2] * kB);
  }
  return img;
}

/** 生成基础"风景"图，返回 {data:Uint8Array(RGBA), w, h} */
function makeBaseScene() {
  const w = S, h = S;
  const data = new Uint8ClampedArray(w * h * 4);

  // 用确定性伪随机（不依赖 Math.random，便于复现）
  let seed = 1337;
  const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r, g, b;
      const horizon = Math.floor(h * 0.55);

      if (y < horizon) {
        // 天空：上深下浅渐变 + 微噪声
        const t = y / horizon;
        r = 90 + t * 130;
        g = 150 + t * 90;
        b = 200 + t * 40;
      } else {
        // 地面：山形 + 近景渐变 + 纹理
        const mt = (Math.sin(x * 0.012) * 0.5 + Math.sin(x * 0.03 + 1) * 0.3) * 40;
        const groundT = (y - horizon) / (h - horizon);
        let base = 70 - groundT * 30 + mt;
        // 近景细节：高频纹理
        base += Math.sin(x * 0.25) * 6 + Math.sin(y * 0.31) * 6;
        r = 60 + base * 0.5;
        g = 90 + base * 0.7;
        b = 50 + base * 0.3;
        // 天际线附近压暗模拟山的剪影
        if (y - horizon < 30) { r *= 0.7; g *= 0.7; b *= 0.7; }
      }
      // 全局微噪声（让清晰图也有正常纹理）
      const n = (rng() - 0.5) * 6;
      data[i]   = clamp255(r + n);
      data[i+1] = clamp255(g + n);
      data[i+2] = clamp255(b + n);
      data[i+3] = 255;
    }
  }
  return grayWorldBalance({ data, w, h });
}

function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

/** 高斯模糊（可分离 1D 卷积） */
function gaussianBlur(img, sigma) {
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const k = makeGaussKernel(sigma, radius);
  return convolveSeparable(img, k, k);
}
function makeGaussKernel(sigma, radius) {
  const k = new Float32Array(radius * 2 + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k[i + radius] = v; sum += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  return k;
}
function convolveSeparable(img, kx, ky) {
  const { data, w, h } = img;
  const out = new Uint8ClampedArray(data.length);
  const r = (ky.length - 1) / 2 | 0;
  const rc = (kx.length - 1) / 2 | 0;
  // 横向
  const tmp = new Float32Array(data.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let i = -rc; i <= rc; i++) {
          const xi = Math.min(w - 1, Math.max(0, x + i));
          s += data[(y * w + xi) * 4 + c] * kx[i + rc];
        }
        tmp[(y * w + x) * 4 + c] = s;
      }
    }
  }
  // 纵向
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let i = -r; i <= r; i++) {
          const yi = Math.min(h - 1, Math.max(0, y + i));
          s += tmp[(yi * w + x) * 4 + c] * ky[i + r];
        }
        out[o + c] = s;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, w, h };
}

/** 加高斯噪声 */
function addNoise(img, sigma) {
  const { data, w, h } = img;
  const out = new Uint8ClampedArray(data);
  let seed = 98765;
  const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const gauss = () => { // Box-Muller
    const u1 = rng() || 1e-9, u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * sigma;
  };
  for (let i = 0; i < data.length; i += 4) {
    out[i]   = clamp255(data[i]   + gauss());
    out[i+1] = clamp255(data[i+1] + gauss());
    out[i+2] = clamp255(data[i+2] + gauss());
    out[i+3] = 255;
  }
  return { data: out, w, h };
}

/** 亮度增益（>1 过曝，<1 欠曝），模拟曝光偏移而非线性缩放 */
function exposureShift(img, gain) {
  const { data, w, h } = img;
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i]   = clamp255(data[i]   * gain);
    out[i+1] = clamp255(data[i+1] * gain);
    out[i+2] = clamp255(data[i+2] * gain);
    out[i+3] = 255;
  }
  return { data: out, w, h };
}

/** 暖偏色：模拟日落/暖光主色调场景。R↑ B↓，刻意打破灰平衡 → 灰世界假设失效反例 */
function warmShift(img, rGain = 1.35, bGain = 0.62) {
  const { data, w, h } = img;
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i]   = clamp255(data[i]   * rGain);
    out[i+1] = clamp255(data[i+1] * 1.05);
    out[i+2] = clamp255(data[i+2] * bGain);
    out[i+3] = 255;
  }
  return { data: out, w, h };
}

// ── 样本配方 ──
export const SAMPLE_RECIPES = [
  // 清晰基准 3 张（不同基底扰动，复现确定性）
  { key: 'clear', variant: 1, make: (b) => b,                 truth: { type: '清晰', defect: '无', expect: '高清晰/正常曝光/低噪点' } },
  { key: 'clear', variant: 2, make: (b) => addNoise(b, 1.0),  truth: { type: '清晰', defect: '极轻微噪声', expect: '高清晰/正常曝光/低噪点' } },
  { key: 'clear', variant: 3, make: (b) => addNoise(b, 1.5),  truth: { type: '清晰', defect: '无', expect: '高清晰/正常曝光/低噪点' } },

  // 模糊 3 张（递增 σ）
  { key: 'blur', variant: 1, make: (b) => gaussianBlur(b, 2.0),  truth: { type: '模糊', defect: '轻度高斯模糊 σ=2', expect: '清晰度下降，曝光/噪点正常' } },
  { key: 'blur', variant: 2, make: (b) => gaussianBlur(b, 4.0),  truth: { type: '模糊', defect: '中度高斯模糊 σ=4', expect: '清晰度明显下降' } },
  { key: 'blur', variant: 3, make: (b) => gaussianBlur(b, 7.0),  truth: { type: '模糊', defect: '严重高斯模糊 σ=7', expect: '清晰度极低' } },

  // 过曝 3 张（递增益）
  { key: 'over', variant: 1, make: (b) => exposureShift(b, 1.4),  truth: { type: '过曝', defect: '+0.5EV 增益1.4', expect: '高光溢出，均值偏高' } },
  { key: 'over', variant: 2, make: (b) => exposureShift(b, 1.8),  truth: { type: '过曝', defect: '+1EV 增益1.8', expect: '大面积过曝' } },
  { key: 'over', variant: 3, make: (b) => exposureShift(b, 2.3),  truth: { type: '过曝', defect: '+1.3EV 增益2.3', expect: '严重过曝' } },

  // 欠曝 3 张
  { key: 'under', variant: 1, make: (b) => exposureShift(b, 0.7), truth: { type: '欠曝', defect: '-0.5EV 增益0.7', expect: '偏暗，暗部死黑' } },
  { key: 'under', variant: 2, make: (b) => exposureShift(b, 0.45),truth: { type: '欠曝', defect: '-1.2EV 增益0.45', expect: '明显欠曝' } },
  { key: 'under', variant: 3, make: (b) => exposureShift(b, 0.28),truth: { type: '欠曝', defect: '-1.8EV 增益0.28', expect: '严重欠曝' } },

  // 噪点 3 张（递增 σ）
  { key: 'noise', variant: 1, make: (b) => addNoise(b, 12), truth: { type: '噪点', defect: 'σ=12 高斯噪声', expect: '噪点明显，清晰度受影响' } },
  { key: 'noise', variant: 2, make: (b) => addNoise(b, 22), truth: { type: '噪点', defect: 'σ=22 高斯噪声', expect: '噪点严重' } },
  { key: 'noise', variant: 3, make: (b) => addNoise(b, 35), truth: { type: '噪点', defect: 'σ=35 高斯噪声', expect: '噪点极严重，细节被淹没' } },

  // 日落暖主调 2 张 —— 灰世界假设失效反例：场景本身偏暖是真实的，不应判为「色偏缺陷」
  { key: 'sunset', variant: 1, make: (b) => warmShift(b, 1.30, 0.66), truth: { type: '日落', defect: '暖光主调（日落场景），R↑B↓', expect: '色偏维度应误判为偏暖红（已知反例）；其余维度正常' } },
  { key: 'sunset', variant: 2, make: (b) => warmShift(b, 1.45, 0.55), truth: { type: '日落', defect: '强暖光主调，R↑↑B↓↓', expect: '色偏维度严重误判（已知反例）' } },
];

export const SAMPLE_LABELS = { clear: '清晰', blur: '模糊', over: '过曝', under: '欠曝', noise: '噪点', sunset: '日落' };

/** 生成所有样本，返回 [{ recipe, imageData, url }] */
export function generateSamples() {
  const base = makeBaseScene();
  return SAMPLE_RECIPES.map((recipe) => {
    // 每张用独立基底扰动：variant 不同则微调 seed
    let scene = base;
    if (recipe.variant > 1) {
      scene = makeBaseSceneVariant(recipe.variant);
    }
    const def = recipe.make(scene);
    const url = imageDataToDataURL(def);
    const imageData = new ImageData(new Uint8ClampedArray(def.data), def.w, def.h);
    return { recipe, imageData, url };
  });
}

function makeBaseSceneVariant(v) {
  // 复用 base 生成逻辑但换 seed，通过临时重写实现
  // 简化：直接返回与 base 同结构但纹理相位不同
  const w = S, h = S;
  const data = new Uint8ClampedArray(w * h * 4);
  let seed = 1337 + v * 7919;
  const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r, g, b;
      const horizon = Math.floor(h * 0.55);
      if (y < horizon) {
        const t = y / horizon;
        r = 90 + t * 130; g = 150 + t * 90; b = 200 + t * 40;
      } else {
        const mt = (Math.sin(x * (0.012 + v*0.001)) * 0.5 + Math.sin(x * 0.03 + v) * 0.3) * 40;
        const groundT = (y - horizon) / (h - horizon);
        let base = 70 - groundT * 30 + mt;
        base += Math.sin(x * 0.25 + v) * 6 + Math.sin(y * 0.31 + v) * 6;
        r = 60 + base * 0.5; g = 90 + base * 0.7; b = 50 + base * 0.3;
        if (y - horizon < 30) { r *= 0.7; g *= 0.7; b *= 0.7; }
      }
      const n = (rng() - 0.5) * 6;
      data[i] = clamp255(r + n); data[i+1] = clamp255(g + n); data[i+2] = clamp255(b + n); data[i+3] = 255;
    }
  }
  return grayWorldBalance({ data, w, h });
}

function imageDataToDataURL(img) {
  const c = document.createElement('canvas');
  c.width = img.w; c.height = img.h;
  c.getContext('2d').putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
  return c.toDataURL('image/jpeg', 0.85);
}
