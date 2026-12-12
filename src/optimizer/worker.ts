import { optimize, type OptInput } from './core';

self.onmessage = (e: MessageEvent<OptInput>) => {
  const res = optimize(e.data, (p) => self.postMessage({ type: 'progress', p }));
  self.postMessage({ type: 'done', ...res });
};
