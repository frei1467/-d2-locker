import type { Item, Manifest, Wish } from './types';

const KEY = 'd2l.wishes';

export const wishes = {
  all(): Wish[] {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
  },
  save(list: Wish[]) { localStorage.setItem(KEY, JSON.stringify(list)); },
};

export const norm = (s: string) => s.normalize('NFKC').toLowerCase();

/**
 * 「各グループのどれか1つ」を、それぞれ別の列から満たせるか。
 * groups: 欲しいパーク名のグループ、cols: 武器の列ごとのパーク名集合
 */
export function canAssign(groups: string[][], cols: Set<string>[]): boolean {
  const g = groups.filter((x) => x.length);
  const used = new Set<number>();
  const rec = (k: number): boolean => {
    if (k === g.length) return true;
    for (let c = 0; c < cols.length; c++) {
      if (used.has(c) || !g[k].some((n) => cols[c].has(n))) continue;
      used.add(c);
      if (rec(k + 1)) return true;
      used.delete(c);
    }
    return false;
  };
  return rec(0);
}

export const colNames = (cols: number[][], m: Manifest) =>
  cols.map((col) => new Set(col.map((h) => m.items[h]?.n).filter(Boolean) as string[]));

/** 手持ち武器がウィッシュに一致するか(同名の武器で、欲しいパークをすべて持つ) */
export function matchesWish(item: Item, w: Wish, m: Manifest): boolean {
  if (!item.perkColumns || item.def.n !== w.name) return false;
  return canAssign(w.cols, colNames(item.perkColumns, m));
}
