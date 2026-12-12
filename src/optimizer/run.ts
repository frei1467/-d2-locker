import type { OptInput, OptResult } from './core';

/** Workerで1回計算する */
export function runOptimizer(input: OptInput): Promise<{ results: OptResult[]; checked: number; perSlot: number[] }> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e) => { if (e.data.type === 'done') { w.terminate(); resolve(e.data); } };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message)); };
    w.postMessage(input);
  });
}
