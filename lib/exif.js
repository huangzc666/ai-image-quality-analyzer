// ─────────────────────────────────────────────────────────────────────────
// exif.js — 最小零依赖 EXIF 解析器（JPEG 的 APP1 段）
//
// 支持：JPEG（含 HEIC 转 JPEG 后）。PNG/WebP 无标准 EXIF，返回 null。
// 提取：ISO(34855)、曝光时间(33434)、光圈(33437)、焦距(37386)、
//       相机型号(271/272)、拍摄时间(36867)。
// 手写 TIFF/IFD parser，~100 行。仅读必要字段，不依赖第三方库。
// 所有 IFD 值偏移均相对 TIFF 头起点（即 "Exif\0\0" 之后的字节）。
// ─────────────────────────────────────────────────────────────────────────

const TAG = {
  Make: 271, Model: 272, Orientation: 274,
  ExposureTime: 33434, FNumber: 33437,
  ISOSpeedRatings: 34855, DateTimeOriginal: 36867,
  FocalLength: 37386,
  ExifIFDPointer: 0x8769,
};
const T = { BYTE: 1, ASCII: 2, SHORT: 3, LONG: 4, RATIONAL: 5, UNDEFINED: 7, SRATIONAL: 10 };

/** 入口：从 ArrayBuffer 解析 EXIF。无 EXIF 返回 null。 */
export function parseExif(buffer) {
  const u8 = new Uint8Array(buffer);
  if (u8.length < 4 || u8[0] !== 0xff || u8[1] !== 0xd8) return null; // 非 JPEG

  let off = 2;
  while (off + 4 < u8.length) {
    if (u8[off] !== 0xff) break;
    const marker = u8[off + 1];
    if (marker === 0xda) break; // SOS 图像数据开始
    const segLen = (u8[off + 2] << 8) | u8[off + 3];
    if (marker === 0xe1) {
      const head = u8.subarray(off + 4, off + 10);
      if (head.length >= 6 && head[0] === 0x45 && head[1] === 0x78 && head[2] === 0x69 &&
          head[3] === 0x66 && head[4] === 0x00 && head[5] === 0x00) {
        // tiff 数据从 off+10 起，到段末。segLen 含长度字段自身。
        const tiffBase = u8.byteOffset + off + 10;
        const tiffEnd = u8.byteOffset + off + 2 + segLen;
        return parseTiff(u8.buffer, tiffBase, tiffEnd - tiffBase);
      }
    }
    off += 2 + segLen;
  }
  return null;
}

// base = tiff 数据在 ArrayBuffer 内的绝对偏移；len = 可用长度（防越界）
function parseTiff(buf, base, len) {
  if (base + 8 > buf.byteLength) return null;
  const avail = Math.min(len || (buf.byteLength - base), buf.byteLength - base);
  if (avail < 8) return null;
  const dv = new DataView(buf, base, avail);
  const little = dv.getUint16(0) === 0x4949; // 'II' 小端
  if (!little && dv.getUint16(0) !== 0x4d4d) return null; // 非 'MM'
  const ifd0Off = dv.getUint32(4, little);
  const ifd0 = parseIFD(dv, ifd0Off, little);

  const exifIFDOff = ifd0[TAG.ExifIFDPointer];
  let exifFields = {};
  if (typeof exifIFDOff === 'number') {
    exifFields = parseIFD(dv, exifIFDOff, little);
  }
  const r = { ...ifd0, ...exifFields };
  return {
    make: str(r[TAG.Make]),
    model: str(r[TAG.Model]),
    iso: num(r[TAG.ISOSpeedRatings]),
    exposureTime: r[TAG.ExposureTime],
    fNumber: r[TAG.FNumber],
    focalLength: r[TAG.FocalLength],
    dateTimeOriginal: str(r[TAG.DateTimeOriginal]),
  };
}

/** 解析一个 IFD，返回 {tag: value}。偏移相对 TIFF 头(dv 起点)。 */
function parseIFD(dv, off, little) {
  const raw = {};
  if (off + 2 > dv.byteLength) return raw;
  const count = dv.getUint16(off, little);
  let p = off + 2;
  for (let i = 0; i < count; i++) {
    if (p + 12 > dv.byteLength) break;
    const tag = dv.getUint16(p, little);
    const type = dv.getUint16(p + 2, little);
    const num = dv.getUint32(p + 4, little);
    const typeSize = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 10: 8 }[type] || 1;
    const dataLen = num * typeSize;
    // data<=4 字节内联在 p+8；否则 p+8 是相对 TIFF 头的指针偏移
    const dataOff = dataLen <= 4 ? p + 8 : dv.getUint32(p + 8, little);
    raw[tag] = readTypedValue(dv, type, num, dataOff, little);
    p += 12;
  }
  return raw;
}

function readTypedValue(dv, type, num, dataOff, little) {
  switch (type) {
    case T.ASCII: return readAscii(dv, dataOff, num);
    case T.SHORT: return dv.getUint16(dataOff, little);
    case T.LONG:  return dv.getUint32(dataOff, little);
    case T.RATIONAL: {
      const n = dv.getUint32(dataOff, little), d = dv.getUint32(dataOff + 4, little);
      return d ? [n, d] : null;
    }
    case T.SRATIONAL: {
      const n = dv.getInt32(dataOff, little), d = dv.getInt32(dataOff + 4, little);
      return d ? [n, d] : null;
    }
    default: return null;
  }
}

function readAscii(dv, off, num) {
  let s = '';
  for (let i = 0; i < num - 1; i++) {
    if (off + i >= dv.byteLength) break;
    const b = dv.getUint8(off + i);
    if (b === 0) break;
    s += String.fromCharCode(b);
  }
  return s;
}

function str(v) { return typeof v === 'string' && v ? v.trim() : null; }
function num(v) { return typeof v === 'number' ? v : null; }

// ── 友好格式化（供 UI 使用）──
export function formatExif(exif) {
  if (!exif) return [];
  const out = [];
  if (exif.exposureTime) {
    const [n, d] = exif.exposureTime;
    out.push({ k: '快门', v: (n / d) < 1 ? `${n}/${d}s` : `${(n / d).toFixed(2)}s` });
  }
  if (exif.fNumber) out.push({ k: '光圈', v: `f/${(exif.fNumber[0] / exif.fNumber[1]).toFixed(1)}` });
  if (exif.iso) out.push({ k: 'ISO', v: `${exif.iso}` });
  if (exif.focalLength) out.push({ k: '焦距', v: `${(exif.focalLength[0] / exif.focalLength[1]).toFixed(0)}mm` });
  if (exif.model) out.push({ k: '机型', v: exif.model });
  if (exif.dateTimeOriginal) out.push({ k: '拍摄时间', v: exif.dateTimeOriginal.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3') });
  return out;
}
