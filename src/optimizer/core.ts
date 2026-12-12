// ロードアウト計算の本体(Worker内で実行)

export interface OptArmor { id: string; slot: number; exotic: boolean; hash: number; set: number; stats: number[] }
export interface SetReq { set: number; count: number }
export type ExoticMode = { kind: 'any' } | { kind: 'none' } | { kind: 'item'; hash: number };
export interface StatRule { min: number; max: number; ignored: boolean }
export interface OptInput {
  slots: number[];               // 5部位のbucketHash
  items: OptArmor[];
  /** STATS順のルール */
  rules: StatRule[];
  /** 優先順位(STATSのインデックスを高い順に) */
  priority: number[];
  setReqs: SetReq[];
  exotic: ExoticMode;
  pinned: Record<number, string>;  // slot -> itemId
  excluded: string[];
  modBudget: number;             // +10ステータスMODの数
  limit: number;
}
export interface OptResult { ids: string[]; base: number[]; stats: number[]; mods: number[]; modsUsed: number; score: number[] }

const N = 6;
const CAP = 200;
const sum = (s: number[]) => s.reduce((a, b) => a + b, 0);

function dominated(a: OptArmor, b: OptArmor) {
  if (a.exotic !== b.exotic || a.set !== b.set || (a.exotic && a.hash !== b.hash)) return false;
  for (let i = 0; i < N; i++) if (a.stats[i] > b.stats[i]) return false;
  return true;
}
function prune(list: OptArmor[], ignored: boolean[]): OptArmor[] {
  // 無視するステータスは比較から外す
  const view = list.map((a) => ({ ...a, stats: a.stats.map((v, i) => (ignored[i] ? 0 : v)), orig: a }));
  const out: typeof view = [];
  view.sort((x, y) => sum(y.stats) - sum(x.stats));
  for (const a of view) if (!out.some((b) => dominated(a, b))) out.push(a);
  return out.map((v) => v.orig);
}

/** MODを割り当てて最終ステータスを出す。最小値を満たせなければnull */
function applyMods(base: number[], inp: OptInput): { stats: number[]; mods: number[]; used: number } | null {
  const stats = [...base];
  const mods = new Array(N).fill(0);
  let used = 0;
  for (let i = 0; i < N; i++) {
    const r = inp.rules[i];
    if (r.ignored) continue;
    while (stats[i] < r.min) {
      if (used >= inp.modBudget) return null;
      stats[i] = Math.min(CAP, stats[i] + 10); mods[i]++; used++;
    }
  }
  // 余ったMODは優先順位の高いステータスから最大値まで振る
  for (const i of inp.priority) {
    const r = inp.rules[i];
    if (r.ignored) continue;
    while (used < inp.modBudget && stats[i] + 10 <= Math.min(r.max, CAP)) {
      stats[i] += 10; mods[i]++; used++;
    }
  }
  return { stats, mods, used };
}

/** 評価値: 最大値で頭打ちにした有効ステータスの合計、次に優先順位順の値 */
function scoreOf(stats: number[], inp: OptInput): number[] {
  const eff = stats.map((v, i) => (inp.rules[i].ignored ? 0 : Math.min(v, inp.rules[i].max)));
  return [sum(eff), ...inp.priority.map((i) => eff[i])];
}
function cmp(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i] - a[i];
  return 0;
}

export function optimize(inp: OptInput, onProgress?: (p: number) => void): { results: OptResult[]; checked: number; perSlot: number[] } {
  const { exotic } = inp;
  const ignored = inp.rules.map((r) => r.ignored);
  const excluded = new Set(inp.excluded);
  const bySlot = inp.slots.map((slot) => {
    const pin = inp.pinned[slot];
    const pool = inp.items.filter((it) => {
      if (it.slot !== slot) return false;
      if (pin) return it.id === pin;
      if (excluded.has(it.id)) return false;
      if (!it.exotic) return true;
      if (exotic.kind === 'none') return false;
      if (exotic.kind === 'item') return it.hash === exotic.hash;
      return true;
    });
    return pin ? pool : prune(pool, ignored);
  });
  const needExotic = exotic.kind === 'item';
  const S = bySlot.length;
  const perSlot = bySlot.map((l) => l.length);

  const maxRem: number[][] = Array.from({ length: S + 1 }, () => new Array(N).fill(0));
  for (let s = S - 1; s >= 0; s--) {
    for (let i = 0; i < N; i++) {
      let m = 0;
      for (const it of bySlot[s]) m = Math.max(m, it.stats[i]);
      maxRem[s][i] = maxRem[s + 1][i] + m;
    }
  }

  let results: OptResult[] = [];
  let worst: number[] | null = null;
  const cur = new Array(N).fill(0);
  const picked: OptArmor[] = [];
  let checked = 0;

  const setCount = (set: number) => { let c = 0; for (const p of picked) if (p.set === set) c++; return c; };

  const rec = (s: number, hasExotic: boolean) => {
    if (s === S) {
      checked++;
      if (needExotic && !hasExotic) return;
      for (const req of inp.setReqs) if (setCount(req.set) < req.count) return;
      const applied = applyMods(cur, inp);
      if (!applied) return;
      const score = scoreOf(applied.stats, inp);
      if (worst && results.length >= inp.limit && cmp(score, worst) >= 0) return;
      results.push({ ids: picked.map((p) => p.id), base: [...cur], stats: applied.stats, mods: applied.mods, modsUsed: applied.used, score });
      if (results.length >= inp.limit * 4) {
        results.sort((a, b) => cmp(a.score, b.score));
        results = results.slice(0, inp.limit);
        worst = results[results.length - 1].score;
      }
      return;
    }
    let need = 0;
    for (let i = 0; i < N; i++) {
      if (inp.rules[i].ignored) continue;
      const d = inp.rules[i].min - cur[i] - maxRem[s][i];
      if (d > 0) need += Math.ceil(d / 10);
    }
    if (need > inp.modBudget) return;
    for (const req of inp.setReqs) if (setCount(req.set) + (S - s) < req.count) return;

    for (const it of bySlot[s]) {
      if (it.exotic && hasExotic) continue;
      picked.push(it);
      for (let i = 0; i < N; i++) cur[i] += it.stats[i];
      rec(s + 1, hasExotic || it.exotic);
      for (let i = 0; i < N; i++) cur[i] -= it.stats[i];
      picked.pop();
    }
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

  results.sort((a, b) => cmp(a.score, b.score));
  return { results: results.slice(0, inp.limit), checked, perSlot };
}
