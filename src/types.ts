export interface DefItem {
  n: string; i?: string; y?: number; t?: number; c?: number; b?: number; tn?: string;
  set?: number; pc?: string; s?: [number, number][]; d?: string;
  dm?: number; am?: number; cl?: number; pk?: number[][]; bk?: number; ix?: number; wm?: string;
  /** 防具のMODソケット [番号, 空プラグ] */ ms?: [number, number][]; ec?: number;
}
export interface DefSet { n: string; p: { c: number; n: string; d: string }[] }
export interface Manifest {
  version: string; lang: string; items: Record<string, DefItem>; sets: Record<string, DefSet>;
  damage?: Record<string, { n: string; i: string }>;
  breakers?: Record<string, { n: string; i: string }>;
}

export interface Character { id: string; classType: number; light: number; emblem?: string; lastPlayed?: number }

export type Owner = 'vault' | string; // characterId

export interface Item {
  id: string;              // itemInstanceId
  hash: number;
  def: DefItem;
  owner: Owner;
  equipped: boolean;
  locked: boolean;
  /** マスターワーク済み */
  masterwork?: boolean;
  power: number;
  gearTier: number;
  slot: number;            // bucketTypeHash of real slot
  damageType?: number;
  /** チャンピオン対策 1:バリア 2:オーバーロード 3:アンストッパブル */
  breaker?: number;
  /** 武器: アーキタイプ(内在パーク) */
  frame?: number;
  /** 装着中の全プラグ(エルゴ・スムの判定用) */
  plugs?: number[];
  /** 防具: アーキタイプ(プラグ) */
  archetype?: number;
  /** 防具: 主・副・第3ステータス(STATSの番号) */
  statOrder?: number[];
  /** 防具: チューニングで伸ばせるステータス(STATSの番号) */
  tuning?: number;
  /** エキゾクラスアイテム: パーク(内在) */
  exoticPerks?: number[];
  /** サブクラス: 構成ソケット / 防具: MODソケット */
  sockets?: SocketInfo[];
  /** 武器: 各列で選べるパーク(現在のプラグ含む) */
  perkColumns?: number[][];
  /** 防具: MODを除いたステータス(STATS順) */
  stats?: number[];
}

export interface SocketInfo { index: number; plug: number; options?: number[]; empty?: number }

export interface Profile { characters: Character[]; items: Item[]; membershipType: number; membershipId: string }

export interface SavedLoadout {
  id: string; name: string; classType: number; itemIds: string[];
  stats?: number[]; mods?: number[]; note?: string; createdAt: string;
  /** サブクラス構成: ソケット番号 -> プラグ */
  subclass?: { hash: number; plugs: [number, number][] };
  /** 防具MOD: アイテムID -> [ソケット番号, プラグ][] */
  armorMods?: Record<string, [number, number][]>;
}

export interface Wish {
  id: string; hash: number; name: string;
  /** 欲しいパーク名を列ごとに。空の列はどれでも可 */
  cols: string[][];
  note?: string; createdAt: string;
}
