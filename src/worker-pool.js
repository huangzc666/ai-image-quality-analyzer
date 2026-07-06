// ─────────────────────────────────────────────────────────────────────────
// worker-pool.js — 单 Worker 封装，分析移出主线程
//
// 设计：用单个 Worker（避免多份 ImageData 副本占内存）。多核时主线程仍可
// 响应 UI。hardwareConcurrency<=1 或 Worker 创建失败时回退主线程 analyze。
// ─────────────────────────────────────────────────────────────────────────

import { analyze } from './analyzer.js';

let worker = null;
let workerBroken = false;
let seq = 0;
const pending = new Map(); // id -> {resolve, reject}

function getWorker() {
  if (workerBroken) return null;
  if (worker) return worker;
  try {
    if (typeof Worker === 'undefined' || (navigator.hardwareConcurrency || 1) <= 1) {
      workerBroken = true;
      return null;
    }
    worker = new Worker(new URL('./analyzer.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const { id, ok, stats, error } = e.data || {};
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      ok ? p.resolve(stats) : p.reject(new Error(error || 'worker 分析失败'));
    };
    worker.onerror = () => { // Worker 不可用，回退
      workerBroken = true;
      pending.forEach((p) => p.resolve(null)); // null 触发回退
      pending.clear();
    };
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
}

/**
 * 异步分析 ImageData。Worker 不可用时回退主线程。
 * @param {ImageData} imageData
 * @returns {Promise<object>} stats
 */
export function analyzeAsync(imageData) {
  const w = getWorker();
  if (!w) return Promise.resolve(analyze(imageData)); // 回退主线程
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, {
      resolve: (stats) => (stats ? resolve(stats) : resolve(analyze(imageData))), // null → 回退
      reject,
    });
    w.postMessage({ id, imageData }, [imageData.data.buffer]); // transfer，避免拷贝
  });
}
