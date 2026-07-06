// ─────────────────────────────────────────────────────────────────────────
// analyzer.worker.js — 把 CV 分析移出主线程
// 接收 ImageData（结构化克隆自动带 Uint8ClampedArray），返回 stats。
// 失败时返回 error，主线程可回退到主线程分析。
// ─────────────────────────────────────────────────────────────────────────

import { analyze } from './analyzer.js';

self.onmessage = (e) => {
  try {
    const { imageData, id } = e.data;
    const stats = analyze(imageData);
    self.postMessage({ id, ok: true, stats });
  } catch (err) {
    self.postMessage({ id: e.data?.id, ok: false, error: err.message });
  }
};
