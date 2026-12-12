// ロードアウト計算の本体(Worker内で実行)

export interface OptArmor { id: string; slot: number; exotic: boolean; hash: number; set: number; stats: number[] }
export interface SetReq { set: number; count: number }
export type ExoticMode = { kind: 'any' } | { kind: 'none' } | { kind: 'item'; hash: number };
export interface OptInput {
  slots: number[];               // 5部位のbucketHash
  items: OptArmor[];
  targets: number[];             // 6ステータスの最低値
  setReqs: SetReq[];
  exotic: ExoticMode;
  modBudget: number;             // +10ステータスMODを何個まで使えるか
  limit: number;
}
export interface OptResult { ids: string[]; stats: number[]; total: number; modsNeeded: number; mods: number[] }

const N = 6;

function dominated(a: OptArmor, b: OptArmor) {
  // bがa以上なら、aは不要
  if (a.exotic !== b.exotic || a.set !== b.set || (a.exotic && a.hash !== b.hash)) return false;
  for (let i = 0; i < N; i++) if (a.stats[i] > b.stats[i]) return false;
  return true;
}

function prune(list: OptArmor[]): OptArmor[] {
  const out: OptArmor[] = [];
  const sorted = [...list].sort((x, y) => sum(y.stats) - sum(x.stats));
  for (const a of sorted) if (!out.some((b) => dominated(a, b))) out.push(a);
  return out;
}
const sum = (s: number[]) => s.reduce((a, b) => a + b, 0);

function modsFor(stats: number[], targets: number[]) {
  const mods = new Array(N).fill(0);
  let n = 0;
  for (let i = 0; i < N; i++) {
    const d = targets[i] - stats[i];
    if (d > 0) { mods[i] = Math.ceil(d / 10); n += mods[i]; }
  }
  return { n, mods };
}

export function optimize(inp: OptInput, onProgress?: (p: number) => void): { results: OptResult[]; checked: number } {
  const { exotic } = inp;
  const bySlot = inp.slots.map((slot) => prune(inp.items.filter((it) => {
    if (it.slot !== slot) return false;
    if (!it.exotic) return true;
    if (exotic.kind === 'none') return false;
    if (exotic.kind === 'item') return it.hash === exotic.hash;
    return true;
  })));
  const needExotic = exotic.kind === 'item';

  // 残り部位で取りうる最大値(枝刈り用)
  const S = bySlot.length;
  const maxRem: number[][] = Array.from({ length: S + 1 }, () => new Array(N).fill(0));
  for (let s = S - 1; s >= 0; s--) {
    for (let i = 0; i < N; i++) {
      let m = 0;
      for (const it of bySlot[s]) m = Math.max(m, it.stats[i]);
      maxRem[s][i] = maxRem[s + 1][i] + m;
    }
  }

  const results: OptResult[] = [];
  const cur = new Array(N).fill(0);
  const picked: OptArmor[] = [];
  let checked = 0;
  let worstKept = -Infinity;
  const score = (r: OptResult) => -r.modsNeeded * 1000 + r.total;

  const setOk = () => {
    for (const req of inp.setReqs) {
      let c = 0;
      for (const p of picked) if (p.set === req.set) c++;
      if (c < req.count) return false;
    }
    return true;
  };

  const rec = (s: number, hasExotic: boolean) => {
    if (s === S) {
      checked++;
      if (needExotic && !hasExotic) return;
      if (!setOk()) return;
      const { n, mods } = modsFor(cur, inp.targets);
      if (n > inp.modBudget) return;
      const r: OptResult = { ids: picked.map((p) => p.id), stats: [...cur], total: sum(cur), modsNeeded: n, mods };
      const sc = score(r);
      if (results.length >= inp.limit && sc <= worstKept) return;
      results.push(r);
      if (results.length > inp.limit * 4) {
        results.sort((a, b) => score(b) - score(a));
        results.length = inp.limit;
        worstKept = score(results[results.length - 1]);
      }
      return;
    }
    // 枝刈り: 残りを最大で引いても目標に届かないなら打ち切り
    let need = 0;
    for (let i = 0; i < N; i++) {
      const d = inp.targets[i] - cur[i] - maxRem[s][i];
      if (d > 0) need += Math.ceil(d / 10);
    }
    if (need > inp.modBudget) return;
    // セット効果: 残り部位数で必要数に届くか
    for (const req of inp.setReqs) {
      let c = 0;
      for (const p of picked) if (p.set === req.set) c++;
      if (c + (S - s) < req.count) return;
    }
    if (needExotic && !hasExotic && !bySlot.slice(s).some((l) => l.some((x) => x.exotic))) return;

    for (const it of bySlot[s]) {
      if (it.exotic && hasExotic) continue;
      picked.push(it);
      for (let i = 0; i < N; i++) cur[i] += it.stats[i];
      rec(s + 1, hasExotic || it.exotic);
      for (let i = 0; i < N; i++) cur[i] -= it.stats[i];
      picked.pop();
    }
    if (s === 0 && onProgress) onProgress(1);
  };

  const first = bySlot[0] ?? [];
  first.forEach((it, idx) => {
    picked.push(it);
    for (let i = 0; i < N; i++) cur[i] += it.stats[i];
    rec(1, it.exotic);
    for (let i = 0; i < N; i++) cur[i] -= it.stats[i];
    picked.pop();
    onProgress?.((idx + 1) / first.length);
  });

  results.sort((a, b) => score(b) - score(a));
  results.length = Math.min(results.length, inp.limit);
  return { results, checked };
}
