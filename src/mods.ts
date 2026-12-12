import { STAT_HASHES } from './config';
import type { Item, Manifest } from './types';

/** ソケットに入れられるMOD(空ソケットと同じカテゴリのもの)。同名は1つにまとめる */
export function modsForSocket(m: Manifest, empty: number | undefined): number[] {
  const pc = empty ? m.items[empty]?.pc : undefined;
  if (!pc) return [];
  const seen = new Map<string, number>();
  for (const [h, d] of Object.entries(m.items)) {
    if (d.pc !== pc || Number(h) === empty) continue;
    if (!seen.has(d.n)) seen.set(d.n, Number(h));
  }
  return [...seen.values()].sort((a, b) => (m.items[a].ec ?? 0) - (m.items[b].ec ?? 0) || m.items[a].n.localeCompare(m.items[b].n, 'ja'));
}

/** STATS順に、+10 のステータスMOD(汎用ソケット用)を探す */
export function statModHashes(m: Manifest): (number | undefined)[] {
  return STAT_HASHES.map((stat) => {
    let best: number | undefined;
    for (const [h, d] of Object.entries(m.items)) {
      if (!d.pc?.endsWith('general') || !d.s || d.s.length !== 1) continue;
      const [sh, v] = d.s[0];
      if (sh === stat && v === 10) { best = Number(h); break; }
    }
    return best;
  });
}

/** 最適化結果のMOD数を、各防具の汎用ソケットに割り振った計画にする */
export function planStatMods(m: Manifest, armor: Item[], counts: number[]): Record<string, [number, number][]> {
  const hashes = statModHashes(m);
  const queue: number[] = [];
  counts.forEach((n, i) => { for (let k = 0; k < n; k++) if (hashes[i]) queue.push(hashes[i]!); });
  const plan: Record<string, [number, number][]> = {};
  for (const it of armor) {
    if (!queue.length) break;
    const general = it.sockets?.find((s) => s.empty && m.items[s.empty]?.pc?.endsWith('general'));
    if (general) plan[it.id] = [[general.index, queue.shift()!]];
  }
  return plan;
}
