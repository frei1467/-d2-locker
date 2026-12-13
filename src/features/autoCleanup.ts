import { ARMOR_BUCKETS, TIER_EXOTIC, WEAPON_BUCKETS } from '../config';
import { loadouts, tags as tagStore } from '../store';
import type { Item, Manifest, Profile } from '../types';
import { matchesWish, wishes } from '../wish';
import { armorCandidates, armorKey, isExoticClass, rank, weaponCandidates } from './VaultCleanup';

export type BuiltinRule = 'dups' | 'healthTuning' | 'lowTier' | 'legacy' | 'weaponExtra';
export interface CustomFilter {
  kind: 'armor' | 'weapon';
  classType?: number;      // 防具
  slot?: number;
  archetype?: string;      // 防具
  third?: number;          // 防具
  tuning?: number;         // 防具
  weaponType?: string;     // 武器
  maxTier?: number;        // この値以下のティア
}
export interface Rule { id: string; enabled: boolean; builtin?: BuiltinRule; custom?: CustomFilter; label: string }

export interface AutoSettings {
  target: number;
  scope: 'vault' | 'all';
  protectLocked: boolean;
  rules: Rule[];
}

export const BUILTIN_LABELS: Record<BuiltinRule, string> = {
  dups: '今の判定の分解候補(武器の重複・防具の同構成)',
  healthTuning: '体力チューニングの防具',
  lowTier: 'Tier1〜2の防具・武器',
  legacy: 'アーキタイプのない旧防具',
  weaponExtra: '同名武器が3本以上あるときの余り(良い2本を残す)',
};

export const defaultSettings = (): AutoSettings => ({
  target: 500, scope: 'vault', protectLocked: true,
  rules: (Object.keys(BUILTIN_LABELS) as BuiltinRule[]).map((b) => ({ id: b, enabled: true, builtin: b, label: BUILTIN_LABELS[b] })),
});

const KEY = 'd2l.autoCleanup';
export const loadSettings = (): AutoSettings => { try { return { ...defaultSettings(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return defaultSettings(); } };
export const saveSettings = (s: AutoSettings) => localStorage.setItem(KEY, JSON.stringify(s));

export interface Pick { item: Item; ruleId: string; reason: string }
export interface AutoResult { poolSize: number; needed: number; picks: Pick[]; shortfall: number; protectedCount: number }

/** 低いほど先に候補にする(ティア → ステータス合計 → パワー) */
export const keepValue = (i: Item) => i.gearTier * 1000 + (i.stats ? i.stats.reduce((a, b) => a + b, 0) : 0) + i.power / 100;

export function runAuto(p: Profile, m: Manifest, s: AutoSettings, fill = false): AutoResult {
  const pool = p.items.filter((i) => (i.perkColumns || i.stats) && (s.scope === 'all' || i.owner === 'vault')
    && (WEAPON_BUCKETS.includes(i.slot) || ARMOR_BUCKETS.includes(i.slot)));
  const needed = Math.max(0, pool.length - s.target);

  // 保護
  const used = new Set(loadouts.all().flatMap((l) => l.itemIds));
  const tagMap = tagStore.all();
  const wishList = wishes.all();
  const bestExotic = new Map<number, Item>();
  for (const i of p.items) {
    if (i.def.t !== TIER_EXOTIC) continue;
    const cur = bestExotic.get(i.hash);
    if (!cur || rank(i) + keepValue(i) > rank(cur) + keepValue(cur)) bestExotic.set(i.hash, i);
  }
  const isProtected = (i: Item) => i.equipped || used.has(i.id) || tagMap[i.id] === 'keep'
    || (s.protectLocked && i.locked) || (i.def.t === TIER_EXOTIC && bestExotic.get(i.hash) === i)
    || (!!i.perkColumns && wishList.some((w) => matchesWish(i, w, m)));
  const candidates = pool.filter((i) => !isProtected(i));
  const protectedCount = pool.length - candidates.length;

  const picked = new Map<string, Pick>();
  const take = (list: Item[], ruleId: string, reason: (i: Item) => string) => {
    for (const i of [...list].sort((a, b) => keepValue(a) - keepValue(b))) {
      if (picked.size >= needed) return;
      if (!picked.has(i.id)) picked.set(i.id, { item: i, ruleId, reason: reason(i) });
    }
  };

  const wc = new Map(weaponCandidates(p, m).map((c) => [c.item.id, c.reason]));
  const ac = armorCandidates(p, m);

  for (const r of s.rules) {
    if (!r.enabled || picked.size >= needed) continue;
    if (r.builtin === 'dups') take(candidates.filter((i) => wc.has(i.id) || ac.has(i.id)), r.id, (i) => wc.get(i.id) ?? ac.get(i.id)!.reason);
    else if (r.builtin === 'healthTuning') take(candidates.filter((i) => i.stats && i.tuning === 1), r.id, () => '体力チューニング');
    else if (r.builtin === 'lowTier') take(candidates.filter((i) => i.gearTier > 0 && i.gearTier <= 2), r.id, (i) => `ティア${i.gearTier}`);
    else if (r.builtin === 'legacy') take(candidates.filter((i) => i.stats && !i.archetype && !isExoticClass(i)), r.id, () => 'アーキタイプのない旧防具');
    else if (r.builtin === 'weaponExtra') {
      const byName = new Map<string, Item[]>();
      for (const i of p.items) if (i.perkColumns && i.def.t !== TIER_EXOTIC) byName.set(i.def.n, [...(byName.get(i.def.n) ?? []), i]);
      const extra: Item[] = [];
      for (const g of byName.values()) {
        if (g.length < 3) continue;
        g.sort((a, b) => keepValue(b) - keepValue(a));
        extra.push(...g.slice(2));
      }
      const ids = new Set(extra.map((i) => i.id));
      take(candidates.filter((i) => ids.has(i.id)), r.id, (i) => `同名の${i.def.n}が3本以上`);
    } else if (r.custom) {
      const c = r.custom;
      take(candidates.filter((i) => {
        if (c.kind === 'armor' ? !i.stats : !i.perkColumns) return false;
        if (c.slot && i.slot !== c.slot) return false;
        if (c.maxTier !== undefined && i.gearTier > c.maxTier) return false;
        if (c.kind === 'weapon') return !c.weaponType || i.def.tn === c.weaponType;
        if (c.classType !== undefined && c.classType >= 0 && i.def.c !== c.classType) return false;
        const k = armorKey(i, m);
        if (c.archetype && k.arch !== c.archetype) return false;
        if (c.third !== undefined && c.third >= 0 && k.third !== c.third) return false;
        if (c.tuning !== undefined && c.tuning >= 0 && k.tuning !== c.tuning) return false;
        return true;
      }), r.id, () => r.label);
    }
  }

  // 補充: 条件で足りない分を、保持価値の低い順に
  if (fill && picked.size < needed) {
    take(candidates, 'fill', (i) => `保持価値が低い(ティア${i.gearTier || '—'})`);
  }
  return { poolSize: pool.length, needed, picks: [...picked.values()], shortfall: Math.max(0, needed - picked.size), protectedCount };
}
