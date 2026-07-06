// ─────────────────────────────────────────────────────────────────────────
// decoder.js — 图片解码 + 内存安全降采样
//
// 关键设计：
// 1. 用 createImageBitmap 解码（OffscreenCanvas 路径，比 <img>+drawImage 快且省内存）
// 2. 大图按 {MAX_ANALYSIS_PIXELS} 预降采样，避免 12MP+ 的 Uint8ClampedArray(48MB+) 撑爆移动端
// 3. 解码即释放 ImageBitmap，所有分析在降采样后的 ImageData 上进行
// ─────────────────────────────────────────────────────────────────────────

import { detectFormat } from './format.js';
import { heicToJpeg } from '../lib/heic-decode.js';
import { parseExif } from '../lib/exif.js';

// 分析允许的最大像素数（长边方向计算）。~3MP 已足够画质统计，且内存安全。
export const MAX_ANALYSIS_PIXELS = 1600; // 长边 px

/**
 * 解码一个 File/Blob 为 { imageData, width, height, fullW, fullH, format, exif, durationMs }
 * @param {File|Blob} file
 * @param {object} opts { maxSide } 降采样长边
 */
export async function decodeImage(file, opts = {}) {
  const maxSide = opts.maxSide ?? MAX_ANALYSIS_PIXELS;
  const t0 = performance.now();

  // 读头部识别格式
  const headBuf = await file.slice(0, 16).arrayBuffer();
  const format = detectFormat(new Uint8Array(headBuf));

  // HEIC：先软解码转 JPEG Blob，再走原生路径
  let decodeSource = file;
  let exif = null;
  if (format === 'heic') {
    const jpegBlob = await heicToJpeg(file);
    decodeSource = jpegBlob;
    // EXIF 在转码后可能丢失，从原 HEIC 头读（HEIC 也含 EXIF APP1）
    exif = await safeParseExif(file);
  } else {
    exif = await safeParseExif(file);
  }

  // createImageBitmap: 原生解码 JPEG/PNG/WebP，可指定 resize 作为硬件加速降采样
  let bitmap;
  try {
    bitmap = await createImageBitmap(decodeSource, {
      imageOrientation: 'from-image', // 自动 EXIF 旋转
      premultiplyAlpha: 'none',
    });
  } catch (err) {
    throw new Error(`解码失败 (${format}): ${err.message}`);
  }

  const fullW = bitmap.width;
  const fullH = bitmap.height;

  // 计算降采样比例
  const scale = Math.min(1, maxSide / Math.max(fullW, fullH));
  const w = Math.max(1, Math.round(fullW * scale));
  const h = Math.max(1, Math.round(fullH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: true });
  // 高质量降采样过滤
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);

  bitmap.close?.();

  return {
    imageData,      // ImageData (w,h, RGBA)
    width: w, height: h,
    fullW, fullH,
    format,
    exif,
    durationMs: performance.now() - t0,
  };
}

/** 安全解析 EXIF：读前 64KB（EXIF 段在文件头），失败返回 null */
async function safeParseExif(file) {
  try {
    const buf = await file.slice(0, 65536).arrayBuffer();
    return parseExif(buf);
  } catch { return null; }
}

/** 生成缩略图 dataURL（用于相册卡片，长边 256） */
export async function makeThumb(file, side = 256) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return { url: canvas.toDataURL('image/jpeg', 0.78), w, h };
}
