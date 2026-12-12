export const API_KEY: string = import.meta.env.VITE_BUNGIE_API_KEY ?? '';
export const CLIENT_ID: string = import.meta.env.VITE_BUNGIE_CLIENT_ID ?? '57489';
export const BUNGIE = 'https://www.bungie.net';
export const ICON_ROOT = 'https://www.bungie.net/common/destiny2_content/icons/';

/** Armor 3.0 の6ステータス(ハッシュは旧ステータスのものを流用) */
export const STATS = [
  { hash: 2996146975, name: '武器' },
  { hash: 392767087, name: '体力' },
  { hash: 1943323491, name: 'クラス' },
  { hash: 1735777505, name: 'グレネード' },
  { hash: 144602215, name: 'スーパー' },
  { hash: 4244567218, name: '近接' },
] as const;
export const STAT_HASHES: number[] = STATS.map((s) => s.hash);

export const BUCKETS = {
  kinetic: 1498876634,
  energy: 2465295065,
  power: 953998645,
  helmet: 3448274439,
  gauntlets: 3551918588,
  chest: 14239492,
  legs: 20886954,
  classItem: 1585787867,
  vault: 138197802,
  subclass: 3284755031,
} as const;
export const ARMOR_BUCKETS: number[] = [BUCKETS.helmet, BUCKETS.gauntlets, BUCKETS.chest, BUCKETS.legs, BUCKETS.classItem];
export const WEAPON_BUCKETS: number[] = [BUCKETS.kinetic, BUCKETS.energy, BUCKETS.power];
export const SLOT_NAMES: Record<number, string> = {
  [BUCKETS.kinetic]: 'キネティック',
  [BUCKETS.energy]: 'エネルギー',
  [BUCKETS.power]: 'パワー',
  [BUCKETS.helmet]: 'ヘルメット',
  [BUCKETS.gauntlets]: 'ガントレット',
  [BUCKETS.chest]: 'チェスト',
  [BUCKETS.legs]: 'レッグ',
  [BUCKETS.classItem]: 'クラスアイテム',
};
export const CLASS_NAMES = ['タイタン', 'ハンター', 'ウォーロック'];
export const TIER_EXOTIC = 6;

/** 武器のパーク列として扱うプラグカテゴリ */
export const PERK_PC = /^(barrels|tubes|bowstrings|blades|scopes|hafts|magazines|magazines_gl|arrows|batteries|guards|grips|stocks|frames|origins)$/;
/** 防具MOD(ステータス計算時に差し引く) */
export const ARMOR_MOD_PC = /^enhancements\./;

/** 属性の並び順: キネティック, アーク, ソーラー, ボイド, ステイシス, ストランド */
export const DAMAGE_ORDER = [3373582085, 2303181850, 1847026933, 3454344768, 151347233, 3949783978];

/** サブクラスのソケット種別(プラグカテゴリ末尾 → 表示名)。表示順もこの順 */
export const SUBCLASS_GROUPS: [string, string][] = [
  ['supers', 'スーパー'], ['class_abilities', 'クラスアビリティ'], ['movement', 'ジャンプ'],
  ['melee', '近接'], ['grenades', 'グレネード'], ['aspects', 'アスペクト'], ['fragments', 'フラグメント'],
];
const GROUP_ALIAS: Record<string, string> = { totems: 'aspects', trinkets: 'fragments' }; // ステイシスだけ別名
export const subclassGroup = (pc?: string) => {
  const last = pc?.split('.').pop() ?? '';
  const key = GROUP_ALIAS[last] ?? last;
  return SUBCLASS_GROUPS.findIndex(([k]) => k === key);
};

/** チャンピオン対策(BreakerType のenum値) */
export const BREAKERS: [number, string][] = [[1, 'バリア'], [2, 'オーバーロード'], [3, 'アンストッパブル']];
