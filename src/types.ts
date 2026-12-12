export interface DefItem {
  n: string; i?: string; y?: number; t?: number; c?: number; b?: number; tn?: string;
  set?: number; pc?: string; s?: [number, number][]; d?: string;
}
export interface DefSet { n: string; p: { c: number; n: string; d: string }[] }
export interface Manifest { version: string; lang: string; items: Record<string, DefItem>; sets: Record<string, DefSet> }

export interface Character { id: string; classType: number; light: number; emblem?: string }

export type Owner = 'vault' | string; // characterId

export interface Item {
  id: string;              // itemInstanceId
  hash: number;
  def: DefItem;
  owner: Owner;
  equipped: boolean;
  locked: boolean;
  power: number;
  gearTier: number;
  slot: number;            // bucketTypeHash of real slot
  /** 武器: 各列で選べるパーク(現在のプラグ含む) */
  perkColumns?: number[][];
  /** 防具: MODを除いたステータス(STATS順) */
  stats?: number[];
}

export interface Profile { characters: Character[]; items: Item[]; membershipType: number; membershipId: string }

export interface SavedLoadout {
  id: string; name: string; classType: number; itemIds: string[];
  stats?: number[]; note?: string; createdAt: string;
}
