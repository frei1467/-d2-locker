import { ARMOR_BUCKETS, BUCKETS, STAT_HASHES, TIER_EXOTIC, WEAPON_BUCKETS, subclassGroup } from './config';
import { planStatMods } from './mods';
import type { ExoticMode, OptResult, StatRule } from './optimizer/core';
import { runOptimizer } from './optimizer/run';
import type { Item, Manifest, Profile, SavedLoadout } from './types';

/** ビルドの共通形式(おすすめ一覧・DIMリンクの両方からこれに変換する) */
export interface BuildSpec {
  id: string; title: string; classType: number;
  note?: string; source?: { label: string; url: string };
  subclass?: number;
  plugs: number[];
  /** 候補ハッシュ(同名の別バージョンを含む) */
  exoticArmor: number[];
  exoticWeapon: number[];
  weapons?: number[];
  mods?: number[];
  /** 優先するステータス(STATSの番号、高い順)。含まれないものは評価しない */
  priority: number[];
  mins?: number[];
  unresolved?: string[];
}

export async function loadBuilds(): Promise<BuildSpec[]> {
  try {
    const r = await fetch(import.meta.env.BASE_URL + 'manifest/builds.json', { cache: 'no-cache' });
    return (await r.json()).builds ?? [];
  } catch { return []; }
}

/** DIMの共有リンク(app.destinyitemmanager.com/loadouts?loadout=...)を読み込む */
export async function parseDimLink(text: string, m: Manifest): Promise<BuildSpec> {
  let url: URL;
  try { url = new URL(text.trim()); } catch { throw new Error('URLの形式ではありません'); }
  if (url.hostname === 'dim.gg') {
    // 短縮リンクは転送先を取得できる場合だけ展開する
    try { const r = await fetch(url.toString(), { redirect: 'follow' }); url = new URL(r.url); } catch { /* CORSで失敗する場合あり */ }
    if (url.hostname === 'dim.gg') throw new Error('dim.gg の短縮リンクは展開できませんでした。リンクを一度ブラウザで開き、表示された app.destinyitemmanager.com から始まるURLを貼ってください。');
  }
  const raw = url.searchParams.get('loadout');
  if (!raw) throw new Error('DIMのロードアウト情報が見つかりません(loadout= を含むURLを貼ってください)');
  const l = JSON.parse(raw);
  const equipped: { hash: number; socketOverrides?: Record<string, number> }[] = [...(l.equipped ?? []), ...(l.unequipped ?? [])];
  const spec: BuildSpec = {
    id: 'dim-' + (l.id ?? Date.now()), title: l.name || 'DIMのロードアウト', classType: l.classType ?? 3,
    note: l.notes, source: { label: 'DIMリンク', url: url.toString() },
    plugs: [], exoticArmor: [], exoticWeapon: [], weapons: [], mods: [...(l.parameters?.mods ?? [])], priority: [], unresolved: [],
  };
  for (const e of equipped) {
    const d = m.items[e.hash];
    if (!d) { spec.unresolved!.push(String(e.hash)); continue; }
    if (d.y === 16) { spec.subclass = e.hash; spec.plugs.push(...Object.values(e.socketOverrides ?? {}).map(Number)); }
    else if (d.y === 3) (d.t === TIER_EXOTIC ? spec.exoticWeapon : spec.weapons!).push(e.hash);
    else if (d.y === 2 && d.t === TIER_EXOTIC) spec.exoticArmor.push(e.hash);
  }
  const ex = l.parameters?.exoticArmorHash;
  if (ex && ex > 0 && !spec.exoticArmor.includes(ex)) spec.exoticArmor.push(ex);
  const mins = [0, 0, 0, 0, 0, 0];
  for (const c of l.parameters?.statConstraints ?? []) {
    const i = STAT_HASHES.indexOf(c.statHash);
    if (i < 0) continue;
    spec.priority.push(i);
    mins[i] = c.minStat ?? (c.minTier ? c.minTier * 10 : 0);
  }
  if (!spec.priority.length) spec.priority = [0, 2, 3, 4, 5];
  spec.mins = mins;
  return spec;
}

export interface BuildPlan {
  loadout: SavedLoadout;
  result?: OptResult;
  warnings: string[];
}

/** ビルドを手持ちで再現する計画を作る */
export async function planBuild(spec: BuildSpec, p: Profile, m: Manifest, characterId: string): Promise<BuildPlan> {
  const warnings: string[] = [];
  const char = p.characters.find((c) => c.id === characterId)!;
  if (spec.classType !== 3 && spec.classType !== char.classType) warnings.push('このビルドは別クラス用です');
  const classType = char.classType;
  const armor = p.items.filter((i) => i.stats && (i.def.c === classType || i.def.c === 3));

  // エキゾ防具
  let exotic: ExoticMode = { kind: 'any' };
  if (spec.exoticArmor.length) {
    const owned = armor.find((a) => spec.exoticArmor.includes(a.hash));
    if (owned) exotic = { kind: 'item', hash: owned.hash };
    else warnings.push(`エキゾ防具「${m.items[spec.exoticArmor[0]]?.n ?? '?'}」を持っていないため、ほかのエキゾで計算しました`);
  }

  // ステータス
  const rules: StatRule[] = [0, 1, 2, 3, 4, 5].map((i) => ({
    min: spec.mins?.[i] ?? 0, max: spec.priority.slice(0, 3).includes(i) ? 200 : 100, ignored: !spec.priority.includes(i),
  }));
  const rest = [0, 1, 2, 3, 4, 5].filter((i) => !spec.priority.includes(i));
  const base = {
    slots: ARMOR_BUCKETS,
    items: armor.map((a) => ({ id: a.id, slot: a.slot, exotic: a.def.t === TIER_EXOTIC, hash: a.hash, set: a.def.set ?? 0, stats: a.stats! })),
    priority: [...spec.priority, ...rest], setReqs: [], exotic, pinned: {}, excluded: [], modBudget: 5, limit: 1,
  };
  let r = await runOptimizer({ ...base, rules });
  if (!r.results.length && rules.some((x) => x.min)) {
    r = await runOptimizer({ ...base, rules: rules.map((x) => ({ ...x, min: 0 })) });
    warnings.push('指定の最低ステータスに届かないため、できるだけ近い組み合わせにしました');
  }
  const result = r.results[0];
  if (!result) warnings.push('防具の組み合わせが見つかりませんでした');
  const armorItems = (result?.ids ?? []).map((id) => p.items.find((i) => i.id === id)!).filter(Boolean);

  // 武器
  const pickWeapon = (hashes: number[]): Item | undefined => p.items
    .filter((i) => i.perkColumns && hashes.includes(i.hash))
    .sort((a, b) => Number(b.owner === characterId) - Number(a.owner === characterId) || b.power - a.power)[0];
  const weaponIds: string[] = [];
  const usedSlots = new Set<number>();
  const wantWeapon = (hashes: number[]) => {
    if (!hashes.length) return;
    const w = pickWeapon(hashes);
    if (w && !usedSlots.has(w.slot)) { weaponIds.push(w.id); usedSlots.add(w.slot); }
    else if (!w) warnings.push(`武器「${m.items[hashes[0]]?.n ?? '?'}」を持っていません`);
  };
  wantWeapon(spec.exoticWeapon);
  for (const h of spec.weapons ?? []) wantWeapon([h]);
  // 足りないスロットは今の装備を使う
  for (const b of WEAPON_BUCKETS) {
    if (usedSlots.has(b)) continue;
    const cur = p.items.find((i) => i.owner === characterId && i.equipped && i.slot === b);
    if (cur && !(cur.def.t === TIER_EXOTIC && weaponIds.some((id) => p.items.find((i) => i.id === id)?.def.t === TIER_EXOTIC))) weaponIds.push(cur.id);
  }

  // サブクラス
  let subclass: SavedLoadout['subclass'];
  if (spec.subclass) {
    const own = p.items.find((i) => i.owner === characterId && i.slot === BUCKETS.subclass && i.hash === spec.subclass);
    if (!own) warnings.push(`サブクラス「${m.items[spec.subclass]?.n ?? '?'}」がこのキャラで見つかりません`);
    else {
      const plugs: Record<number, number> = Object.fromEntries((own.sockets ?? []).map((s) => [s.index, s.plug]));
      const taken = new Set<number>();
      for (const h of spec.plugs) {
        const g = subclassGroup(m.items[h]?.pc);
        const sock = (own.sockets ?? []).find((s) => !taken.has(s.index) && subclassGroup(m.items[s.plug]?.pc) === g && (s.options ?? []).includes(h));
        if (sock) { plugs[sock.index] = h; taken.add(sock.index); }
        else if (!Object.values(plugs).includes(h)) warnings.push(`「${m.items[h]?.n ?? h}」は未解除か、入れる枠がありません`);
      }
      subclass = { hash: own.hash, plugs: Object.entries(plugs).map(([k, v]) => [Number(k), v]) };
    }
  }

  // MOD: ステータスMOD + ビルド指定のMOD
  const armorMods = result ? planStatMods(m, armorItems, result.mods) : {};
  for (const h of spec.mods ?? []) {
    const pc = m.items[h]?.pc;
    if (!pc) continue;
    let placed = false;
    for (const it of armorItems) {
      const used = new Set((armorMods[it.id] ?? []).map(([i]) => i));
      const s = it.sockets?.find((x) => !used.has(x.index) && x.empty && m.items[x.empty]?.pc === pc);
      if (s) { armorMods[it.id] = [...(armorMods[it.id] ?? []), [s.index, h]]; placed = true; break; }
    }
    if (!placed) warnings.push(`MOD「${m.items[h]?.n ?? h}」を入れる枠がありません`);
  }

  const loadout: SavedLoadout = {
    id: crypto.randomUUID(), name: spec.title, classType, itemIds: [...weaponIds, ...(result?.ids ?? [])],
    mods: result?.mods, subclass, armorMods: Object.keys(armorMods).length ? armorMods : undefined,
    note: [spec.note, spec.source ? `出典: ${spec.source.url}` : ''].filter(Boolean).join('\n'), createdAt: new Date().toISOString(),
  };
  return { loadout, result, warnings };
}
