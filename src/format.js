// ─────────────────────────────────────────────────────────────────────────
// format.js — 图像格式识别、差异说明与解码注意事项
// ─────────────────────────────────────────────────────────────────────────

/** 通过魔数（magic bytes）识别图片格式，比 trust extension 更可靠 */
export function detectFormat(uint8) {
  const b = uint8;
  if (!b || b.length < 12) return 'unknown';
  // JPEG: FF D8 FF
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  // WebP: RIFF .... WEBP
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  // HEIC/HEIF: ftyp heic/mif1
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 &&
      (b[8] === 0x68 && b[9] === 0x65 && b[10] === 0x69 && b[11] === 0x63)) return 'heic';
  return 'unknown';
}

export const FORMAT_INFO = {
  jpeg: {
    name: 'JPEG',
    mime: 'image/jpeg',
    compression: '有损（DCT）',
    supportsAlpha: false,
    typical: '照片',
    note: '渐进式 JPEG 可增量显示；高压缩比会产生块效应（block artifacts）。解码成熟、最快。',
  },
  png: {
    name: 'PNG',
    mime: 'image/png',
    compression: '无损（DEFLATE）',
    supportsAlpha: true,
    typical: '图标 / 截图 / 透明素材',
    note: '无损但文件偏大。注意大尺寸 PNG 解码后内存占用 = w·h·4 字节，12MP 约 48MB。',
  },
  webp: {
    name: 'WebP',
    mime: 'image/webp',
    compression: '有损 / 无损均可',
    supportsAlpha: true,
    typical: '网页图（替代 JPEG/PNG）',
    note: '同质量下比 JPEG 小 25–35%。所有现代浏览器原生解码。VP8 帧内编码。',
  },
  heic: {
    name: 'HEIC',
    mime: 'image/heic',
    compression: '有损（HEVC/H.265 帧内）',
    supportsAlpha: true,
    typical: 'iPhone 默认拍照格式',
    note: '压缩率高（同质量比 JPEG 小 ~50%）。浏览器原生解码支持有限，本工具用 heic2any 软解码转 JPEG 后分析，需首次联网加载库；大 HEIC 单图解码可能 >1s。',
  },
  unknown: {
    name: '未知', mime: '', compression: '—', supportsAlpha: false, typical: '—', note: '无法识别魔数。',
  },
};

export function formatInfo(key) { return FORMAT_INFO[key] || FORMAT_INFO.unknown; }

/** 人类可读的字节大小 */
export function humanSize(bytes) {
  if (!bytes && bytes !== 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** 像素数 → MP 表示 */
export function humanMP(w, h) {
  const mp = (w * h) / 1e6;
  return mp >= 1 ? `${mp.toFixed(1)} MP` : `${(w * h / 1e3).toFixed(0)} KP`;
}
