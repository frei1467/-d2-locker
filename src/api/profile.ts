import { ARMOR_BUCKETS, ARMOR_MOD_PC, BUCKETS, PERK_PC, STAT_HASHES, WEAPON_BUCKETS, subclassGroup } from '../config';
import type { Character, Item, Manifest, Profile } from '../types';
import { getToken } from './auth';
import { bungie } from './bungie';

// 100 Profiles, 102 ProfileInventories, 200 Characters, 201 CharacterInventories,
// 205 CharacterEquipment, 300 ItemInstances, 304 ItemStats, 305 ItemSockets, 310 ItemReusablePlugs
const COMPONENTS = '100,102,200,201,205,300,304,305,310';

export async function loadMembership(): Promise<{ membershipType: number; membershipId: string }> {
  const r = await bungie<any>('/User/GetMembershipsForCurrentUser/');
  const list: any[] = r.destinyMemberships ?? [];
  if (!list.length) throw new Error('Destiny 2のアカウントが見つかりません');
  const primary = list.find((m) => m.membershipId === r.primaryMembershipId)
    ?? list.find((m) => m.crossSaveOverride === m.membershipType || !m.crossSaveOverride)
    ?? list[0];
  return { membershipType: primary.membershipType, membershipId: primary.membershipId };
}

export async function loadProfile(m: Manifest, mem?: { membershipType: number; membershipId: string }): Promise<Profile> {
  if (!getToken()) throw new Error('未ログインです');
  const { membershipType, membershipId } = mem ?? (await loadMembership());
  const r = await bungie<any>(`/Destiny2/${membershipType}/Profile/${membershipId}/?components=${COMPONENTS}`);

  const characters: Character[] = Object.values<any>(r.characters?.data ?? {}).map((c) => ({
    id: c.characterId, classType: c.classType, light: c.light, emblem: c.emblemPath, lastPlayed: Date.parse(c.dateLastPlayed) || 0,
  })).sort((a, b) => a.classType - b.classType);

  const comp = r.itemComponents ?? {};
  const instances = comp.instances?.data ?? {};
  const stats = comp.stats?.data ?? {};
  const sockets = comp.sockets?.data ?? {};
  const reusable = comp.reusablePlugs?.data ?? {};

  const items: Item[] = [];
  const add = (raw: any, owner: string, equipped: boolean) => {
    if (!raw.itemInstanceId) return;
    const def = m.items[raw.itemHash];
    if (!def || (def.y !== 2 && def.y !== 3 && def.y !== 16)) return;
    const slot = def.b ?? raw.bucketHash;
    if (!ARMOR_BUCKETS.includes(slot) && !WEAPON_BUCKETS.includes(slot) && slot !== BUCKETS.subclass) return;
    const inst = instances[raw.itemInstanceId] ?? {};
    const item: Item = {
      id: raw.itemInstanceId,
      hash: raw.itemHash,
      def,
      owner,
      equipped,
      locked: (raw.state & 1) === 1,
      masterwork: (raw.state & 4) === 4,
      power: inst.primaryStat?.value ?? 0,
      gearTier: inst.gearTier ?? 0,
      slot,
      damageType: inst.damageTypeHash ?? def.dm,
      breaker: inst.breakerType || def.bk || undefined,  // フレームが変わる場合は下で上書き
    };
    const sk: any[] = sockets[raw.itemInstanceId]?.sockets ?? [];
    if (def.y === 16) {
      const opts = reusable[raw.itemInstanceId]?.plugs ?? {};
      item.sockets = sk.map((s, i) => ({
        index: i, plug: s.plugHash,
        options: (opts[i] ?? []).filter((p: any) => p.canInsert !== false).map((p: any) => p.plugItemHash),
      })).filter((s) => s.plug && subclassGroup(m.items[s.plug]?.pc) >= 0);
    } else if (def.y === 3) {
      const opts = reusable[raw.itemInstanceId]?.plugs ?? {};
      const cols: number[][] = [];
      sk.forEach((s, i) => {
        const hashes = new Set<number>();
        if (s.plugHash) hashes.add(s.plugHash);
        for (const p of opts[i] ?? []) hashes.add(p.plugItemHash);
        const perks = [...hashes].filter((h) => PERK_PC.test(m.items[h]?.pc ?? ''));
        if (perks.length) cols.push(perks);
      });
      item.perkColumns = cols;
      item.frame = sk.map((s) => s.plugHash).find((h) => h && m.items[h]?.pc === 'intrinsics');
      item.plugs = sk.map((s) => s.plugHash).filter((h) => h);
      if (!inst.breakerType && item.frame && m.items[item.frame]?.bk) item.breaker = m.items[item.frame].bk;
    } else {
      const st = stats[raw.itemInstanceId]?.stats ?? {};
      const base = STAT_HASHES.map((h) => st[h]?.value ?? 0);
      // 装着中のMODによる増減を差し引いて素のステータスにする
      for (const s of sk) {
        const plug = s.plugHash && s.isEnabled !== false ? m.items[s.plugHash] : undefined;
        if (!plug?.pc || !ARMOR_MOD_PC.test(plug.pc) || !plug.s) continue;
        for (const [h, v] of plug.s) {
          const i = STAT_HASHES.indexOf(h);
          if (i >= 0) base[i] = Math.max(0, base[i] - v);
        }
      }
      item.stats = base;
      item.sockets = (def.ms ?? []).map(([i, empty]) => ({ index: i, plug: sk[i]?.plugHash ?? empty, empty }));
      // アーキタイプ・主副第3ステータス・チューニング
      const opts = reusable[raw.itemInstanceId]?.plugs ?? {};
      const statOrder: number[] = [];
      const perks: number[] = [];
      sk.forEach((s, i) => {
        const plug = s.plugHash ? m.items[s.plugHash] : undefined;
        if (!plug?.pc) return;
        if (plug.pc === 'armor_archetypes') item.archetype = s.plugHash;
        else if (plug.pc === 'armor_stats' && plug.s?.length) statOrder.push(STAT_HASHES.indexOf(plug.s[0][0]));
        else if (plug.pc === 'intrinsics') perks.push(s.plugHash);
        else if (plug.pc.includes('tuning')) {
          // 選べるチューニング(+X / -Y)に共通する +X がそのアイテムのチューニング対象
          const plus = new Map<number, number>();
          for (const o of [{ plugItemHash: s.plugHash }, ...(opts[i] ?? [])]) {
            for (const [h, v] of m.items[o.plugItemHash]?.s ?? []) if (v > 0) plus.set(h, (plus.get(h) ?? 0) + 1);
          }
          const top = [...plus.entries()].sort((a, b) => b[1] - a[1])[0];
          if (top && top[1] >= 2) item.tuning = STAT_HASHES.indexOf(top[0]);
        }
      });
      if (statOrder.length) item.statOrder = statOrder;
      if (def.t === 6 && slot === ARMOR_BUCKETS[4] && perks.length) item.exoticPerks = perks;
    }
    items.push(item);
  };

  for (const raw of r.profileInventory?.data?.items ?? []) add(raw, 'vault', false);
  for (const [cid, inv] of Object.entries<any>(r.characterInventories?.data ?? {})) {
    for (const raw of inv.items) add(raw, cid, false);
  }
  for (const [cid, inv] of Object.entries<any>(r.characterEquipment?.data ?? {})) {
    for (const raw of inv.items) add(raw, cid, true);
  }

  return { characters, items, membershipType, membershipId };
}
