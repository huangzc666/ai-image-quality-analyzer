// ─────────────────────────────────────────────────────────────────────────
// heic-decode.js — HEIC/HEIF 软解码（按需加载 heic2any）
//
// HEIC 是 HEVC/H.265 帧内编码，浏览器原生解码支持有限（仅 Safari 部分支持）。
// 这里用 heic2any 在浏览器内把 HEIC 转 JPEG Blob，再交给原生 createImageBitmap。
// 库首次按需从 esm.sh 动态 import（联网后浏览器缓存），不进 SW 首包预缓存。
// 注意：软解码较慢，大 HEIC 单图可能 >1s，需在文档中说明。
// ─────────────────────────────────────────────────────────────────────────

let _heic2any = null;
let _loading = null;

/** 按需加载 heic2any（单例，避免重复加载） */
async function loadHeic2any() {
  if (_heic2any) return _heic2any;
  if (_loading) return _loading;
  _loading = import('https://esm.sh/heic2any@0.0.4').then((m) => {
    _heic2any = m.default || m;
    return _heic2any;
  }).catch((err) => {
    _loading = null; // 失败则允许重试
    throw new Error(`HEIC 解码库加载失败（需联网首次加载）：${err.message}`);
  });
  return _loading;
}

/**
 * 把 HEIC Blob 转成 JPEG Blob
 * @param {Blob} blob HEIC 文件
 * @returns {Promise<Blob>} JPEG Blob
 */
export async function heicToJpeg(blob) {
  const heic2any = await loadHeic2any();
  const result = await heic2any({ blob, toType: 'image/jpeg', quality: 0.9 });
  // heic2any 可能返回 Blob 或 Blob[]（多图）
  if (Array.isArray(result)) return result[0];
  return result;
}

/** 探测当前环境是否可能支持 HEIC（仅作 UI 提示，非绝对判断） */
export function isHeicLikelySupported() {
  return typeof WebAssembly !== 'undefined';
}
