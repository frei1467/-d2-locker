import { useMemo, useState } from 'preact/hooks';
import { ARMOR_BUCKETS, BUCKETS, PERK_PC, CLASS_NAMES, SLOT_NAMES, STATS, TIER_EXOTIC, WEAPON_BUCKETS } from '../config';
import { moveItem, setLock } from '../api/actions';
import { loadouts, tags as tagStore, type Tag } from '../store';
import type { Item, Manifest, Profile } from '../types';
import { DmgBreaker, Icon, ItemTile, ownerLabel } from '../ui';
import { AutoCleanup } from './AutoCleanup';
import { ItemDetail, traitCols } from './ItemDetail';
import { charOrder, planJunk, runJunk, type JunkPlan } from './junkTransfer';

interface Candidate { item: Item; reason: string; better: Item }

const perkNameSet = (w: Item, m: Manifest) => new Set(w.perkColumns!.flat().map((h) => m.items[h]?.n).filter(Boolean));
/** 旧防具などでプラグがない場合の配分: 値の大きい順に上位3つ */
const patternOf = (stats: number[]) => stats.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, 3).map(([, i]) => i);
export const rank = (i: Item) => (i.locked ? 1e6 : 0) + (i.equipped ? 1e5 : 0) + i.gearTier * 1e4 + i.power;
export const total = (i: Item) => i.stats!.reduce((x, y) => x + y, 0);
/** エルゴ・スム(ランダムロールのエキゾ剣)は別枠で扱う */
export const isErgo = (i: Item) => /エルゴ|Ergo Sum/i.test(i.def.n);
export const isExoticClass = (i: Item) => i.def.t === TIER_EXOTIC && i.slot === BUCKETS.classItem;

/** 防具の3要素: アーキタイプ、第3ステータス、チューニング */
export function armorKey(a: Item, m: Manifest) {
  const order = a.statOrder?.length ? a.statOrder : patternOf(a.stats!);
  const arch = a.archetype ? m.items[a.archetype]?.n ?? '' : `(配分)${order.slice(0, 2).map((i) => STATS[i]?.name).join('/')}`;
  const third = order[2];
  return { arch, third, tuning: a.tuning, primary: order[0], secondary: order[1] };
}
export const statName = (i?: number) => (i === undefined || i < 0 ? '—' : STATS[i]?.name ?? '—');

export function weaponCandidates(p: Profile, m: Manifest): Candidate[] {
  const out: Candidate[] = [];
  const byHash = new Map<number, Item[]>();
  for (const w of p.items) if (w.perkColumns) byHash.set(w.hash, [...(byHash.get(w.hash) ?? []), w]);
  for (const group of byHash.values()) {
    if (group.length < 2) continue;
    const sets = new Map(group.map((w) => [w.id, perkNameSet(w, m)]));
    for (const a of group) {
      const A = sets.get(a.id)!;
      const better = group.find((b) => {
        if (b === a) return false;
        const B = sets.get(b.id)!;
        for (const n of A) if (!B.has(n)) return false;
        return B.size > A.size || rank(b) > rank(a) || (rank(b) === rank(a) && b.id > a.id);
      });
      if (better) out.push({ item: a, better, reason: `同じ武器「${better.def.n}」(${ownerLabel(better, p.characters)})がこのパークをすべて持っています` });
    }
  }
  return out;
}

/** 防具: クラス・部位・セット(エキゾは同じエキゾ)・アーキタイプ・第3・チューニングが同じものの中で一番良い1つを残す */
export function armorCandidates(p: Profile, m: Manifest): Map<string, Candidate> {
  const out = new Map<string, Candidate>();
  const groups = new Map<string, Item[]>();
  for (const a of p.items) {
    if (!a.stats || isExoticClass(a)) continue;
    const k = armorKey(a, m);
    const key = [a.def.c, a.slot, a.def.t === TIER_EXOTIC ? `x${a.hash}` : a.def.set ?? 0, k.arch, k.third, k.tuning ?? '-'].join('|');
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((x, y) => y.gearTier - x.gearTier || total(y) - total(x) || rank(y) - rank(x) || (y.id > x.id ? 1 : -1));
    const best = g[0];
    for (const a of g.slice(1)) {
      const reason = a.gearTier < best.gearTier
        ? `同じ構成でティア${best.gearTier}の「${best.def.n}」(${ownerLabel(best, p.characters)})があります`
        : `同じ構成の「${best.def.n}」(${ownerLabel(best, p.characters)})の方が合計が同じか高いです`;
      out.set(a.id, { item: a, better: best, reason });
    }
  }
  // エキゾクラスアイテム: 同じパークの組み合わせが重複していれば、一番良い1つ以外を候補に
  const ex = new Map<string, Item[]>();
  for (const a of p.items) {
    if (!isExoticClass(a) || !a.exoticPerks) continue;
    const key = [a.hash, ...a.exoticPerks.map((h) => m.items[h]?.n ?? h).sort()].join('|');
    ex.set(key, [...(ex.get(key) ?? []), a]);
  }
  for (const g of ex.values()) {
    if (g.length < 2) continue;
    g.sort((x, y) => y.gearTier - x.gearTier || total(y) - total(x) || rank(y) - rank(x));
    for (const a of g.slice(1)) out.set(a.id, { item: a, better: g[0], reason: `同じパークの組み合わせの「${g[0].def.n}」(${ownerLabel(g[0], p.characters)})があります` });
  }
  return out;
}

export function VaultCleanup({ profile, manifest }: { profile: Profile; manifest: Manifest }) {
  const [kind, setKind] = useState<'weapons' | 'ergo' | 'armor' | 'exoticClass' | 'auto'>('armor');
  const [vaultOnly, setVaultOnly] = useState(false);
  const [hideLocked, setHideLocked] = useState(false);
  const [candOnly, setCandOnly] = useState(false);
  const [archF, setArchF] = useState('');
  const [thirdF, setThirdF] = useState(-1);
  const [tuneF, setTuneF] = useState(-1);
  const [slotF, setSlotF] = useState(0);
  const [cls, setCls] = useState(profile.characters[0]?.classType ?? 0);
  const [tagMap, setTagMap] = useState<Record<string, Tag>>(tagStore.all());
  const [busy, setBusy] = useState('');
  const [, force] = useState(0);

  const weaponCands = useMemo(() => weaponCandidates(profile, manifest), [profile, manifest]);
  const armorCands = useMemo(() => armorCandidates(profile, manifest), [profile, manifest]);
  const used = useMemo(() => new Set(loadouts.all().flatMap((l) => l.itemIds)), []);
  const vaultCount = profile.items.filter((i) => i.owner === 'vault').length;
  const visible = (i: Item) => (!vaultOnly || i.owner === 'vault') && (!hideLocked || !i.locked);
  const isCand = (i: Item) => armorCands.has(i.id) && !used.has(i.id) && tagMap[i.id] !== 'keep';

  // 防具: セット → 部位 → アーキタイプ → 第3 → チューニング の順
  const armorList = useMemo(() => {
    const list = profile.items.filter((i) => i.stats && !isExoticClass(i) && i.def.c === cls && visible(i) && (!candOnly || isCand(i)));
    const setName = (i: Item) => (i.def.t === TIER_EXOTIC ? '￿エキゾ' : i.def.set ? manifest.sets[i.def.set]?.n ?? '' : '￾セットなし');
    const keyOf = new Map(list.map((i) => [i.id, armorKey(i, manifest)]));
    return list.filter((i) => {
      const k = keyOf.get(i.id)!;
      return (!archF || k.arch === archF) && (thirdF < 0 || k.third === thirdF) && (tuneF < 0 || k.tuning === tuneF) && (!slotF || i.slot === slotF);
    }).sort((a, b) => {
      const ka = keyOf.get(a.id)!, kb = keyOf.get(b.id)!;
      return setName(a).localeCompare(setName(b), 'ja') || ARMOR_BUCKETS.indexOf(a.slot) - ARMOR_BUCKETS.indexOf(b.slot)
        || ka.arch.localeCompare(kb.arch, 'ja') || (ka.third ?? 9) - (kb.third ?? 9) || (ka.tuning ?? 9) - (kb.tuning ?? 9)
        || b.gearTier - a.gearTier || total(b) - total(a);
    }).map((i) => ({ item: i, key: keyOf.get(i.id)!, group: setName(i).replace(/^[￿￾]/, '') }));
  }, [profile, manifest, cls, vaultOnly, hideLocked, candOnly, tagMap, armorCands, archF, thirdF, tuneF, slotF]);
  const archetypes = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of profile.items) {
      if (!i.stats || i.def.c !== cls || isExoticClass(i)) continue;
      const k = armorKey(i, manifest);
      if (k.arch && !k.arch.startsWith('(') && !m.has(k.arch)) m.set(k.arch, `${statName(k.primary)}・${statName(k.secondary)}`);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ja'));
  }, [profile, manifest, cls]);

  // セット → 部位 の2段のまとまり(開閉式)
  const armorGroups = useMemo(() => {
    const out: { name: string; slots: { slot: number; rows: typeof armorList }[] }[] = [];
    for (const r of armorList) {
      let g = out[out.length - 1];
      if (!g || g.name !== r.group) { g = { name: r.group, slots: [] }; out.push(g); }
      let sl = g.slots[g.slots.length - 1];
      if (!sl || sl.slot !== r.item.slot) { sl = { slot: r.item.slot, rows: [] }; g.slots.push(sl); }
      sl.rows.push(r);
    }
    return out;
  }, [armorList]);
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const toggleKey = (k: string) => { const s = new Set(openKeys); s.has(k) ? s.delete(k) : s.add(k); setOpenKeys(s); };

  const exoticClass = useMemo(() => profile.items.filter((i) => isExoticClass(i) && i.def.c === cls && visible(i))
    .sort((a, b) => (a.exoticPerks ?? []).map((h) => manifest.items[h]?.n).join().localeCompare((b.exoticPerks ?? []).map((h) => manifest.items[h]?.n).join(), 'ja')),
  [profile, manifest, cls, vaultOnly, hideLocked]);
  const perkCount = useMemo(() => {
    const c = new Map<string, number>();
    for (const i of profile.items) if (isExoticClass(i) && i.exoticPerks) {
      const k = i.exoticPerks.map((h) => manifest.items[h]?.n).sort().join('+');
      c.set(k, (c.get(k) ?? 0) + 1);
    }
    return c;
  }, [profile, manifest]);

  // 同名の武器が2つ以上あるものは、パークに関係なくすべて表示(エルゴ・スムは別タブ)
  const candReason = useMemo(() => new Map(weaponCands.map((c) => [c.item.id, c.reason])), [weaponCands]);
  const weaponGroups = useMemo(() => {
    const byName = new Map<string, Item[]>();
    for (const w of profile.items) if (w.perkColumns && !isErgo(w)) byName.set(w.def.n, [...(byName.get(w.def.n) ?? []), w]);
    return [...byName.entries()].filter(([, g]) => g.length > 1)
      .map(([name, g]) => ({ name, items: g.filter(visible).sort((a, b) => b.gearTier - a.gearTier || b.power - a.power), count: g.length }))
      .filter((g) => g.items.length)
      .sort((a, b) => WEAPON_BUCKETS.indexOf(a.items[0].slot) - WEAPON_BUCKETS.indexOf(b.items[0].slot)
        || (a.items[0].def.tn ?? '').localeCompare(b.items[0].def.tn ?? '', 'ja') || a.name.localeCompare(b.name, 'ja'));
  }, [profile, vaultOnly, hideLocked]);
  const ergo = useMemo(() => profile.items.filter((w) => w.perkColumns && isErgo(w) && visible(w)), [profile, vaultOnly, hideLocked]);
  // エルゴ・スム: フレーム(内在)とメインパーク(特性列の現在のパーク)で比べる
  /** エルゴ・スムの装着プラグを フレーム / メインパーク / その他 に分ける(共通のトランセンデンス決闘者は除外) */
  const ergoParts = (w: Item) => {
    const hs = [...new Set(w.plugs ?? [])].filter((h) => {
      const d = manifest.items[h];
      if (!d?.n || /トランセンデンス|決闘者|Transcendent/i.test(d.n)) return false;
      return d.pc === 'intrinsics' || PERK_PC.test(d.pc ?? '') || /exotic/i.test(d.pc ?? '') && !/masterwork|empty/i.test(d.pc ?? '');
    });
    const frame = hs.find((h) => /フレーム|Frame/i.test(manifest.items[h].n));
    const main = hs.find((h) => h !== frame && /^(frames|intrinsics)$|exotic/i.test(manifest.items[h].pc ?? ''));
    const others = hs.filter((h) => h !== frame && h !== main);
    return { frame, main, others };
  };
  const ergoKey = (w: Item) => { const p = ergoParts(w); return [p.frame ? manifest.items[p.frame].n : '', p.main ? manifest.items[p.main].n : ''].join('|'); };
  const ergoCount = useMemo(() => {
    const c = new Map<string, number>();
    for (const w of profile.items) if (w.perkColumns && isErgo(w)) c.set(ergoKey(w), (c.get(ergoKey(w)) ?? 0) + 1);
    return c;
  }, [profile, manifest]);
  const [detail, setDetail] = useState<Item | null>(null);
  /** 武器整理用: アーキタイプ・属性・対チャンピオンと、左右の特性列 */
  const perkCols = (w: Item) => {
    const cols = traitCols(w, manifest);
    return (
      <div class="weapon-sum">
        <div class="row">
          {w.frame && <span class="tag-arch" title={manifest.items[w.frame]?.d}>{manifest.items[w.frame]?.n}</span>}
          <DmgBreaker m={manifest} dmg={w.damageType} breaker={w.breaker} />
        </div>
        <div class="perk-cols">
          {cols.map((col, i) => (
            <div class="perk-col">
              <small class="muted">{cols.length === 2 ? (i === 0 ? '左' : '右') : `特性${i + 1}`}</small>
              {col.map((h, j) => <span class={'perk' + (j === 0 ? ' on' : '')} title={manifest.items[h]?.d}><Icon def={manifest.items[h]} size={22} /> {manifest.items[h]?.n}</span>)}
            </div>
          ))}
        </div>
        <button class="ghost small" onClick={() => setDetail(w)}>詳細(全列)</button>
      </div>
    );
  };

  const tag = (id: string, t: Tag | null) => { tagStore.set(id, t); setTagMap(tagStore.all()); };
  const toggleLock = async (it: Item) => {
    setBusy(it.id);
    try { await setLock(profile, it, !it.locked); force((x) => x + 1); } catch (e: any) { alert(e.message); }
    setBusy('');
  };
  const [moveMsg, setMoveMsg] = useState<{ id: string; msg: string } | null>(null);
  const move = async (it: Item, to: string) => {
    setBusy(it.id); setMoveMsg({ id: it.id, msg: '移動中…' });
    try { await moveItem(profile, it, to, (msg) => setMoveMsg({ id: it.id, msg })); setMoveMsg(null); }
    catch (e: any) { setMoveMsg({ id: it.id, msg: e.message }); }
    setBusy(''); force((x) => x + 1);
  };
  const [junkPlan, setJunkPlan] = useState<JunkPlan | null>(null);
  const [junkMsg, setJunkMsg] = useState('');
  const [junkErr, setJunkErr] = useState<string[]>([]);
  const runJunkPlan = async () => {
    if (!junkPlan) return;
    setBusy('junk'); setJunkErr([]);
    const { errors: errs, unlocked } = await runJunk(profile, junkPlan, (i) => tagMap[i.id] === 'junk', setJunkMsg);
    setJunkErr(errs); setJunkMsg(`完了: ロック解除 ${unlocked} 件${errs.length ? ` / 失敗 ${errs.length} 件` : ''}`);
    setJunkPlan(null); setBusy(''); force((x) => x + 1);
  };
  const actions = (it: Item) => (
    <>
    <div class="row">
      <span class="muted">移動:</span>
      {it.owner !== 'vault' && <button disabled={busy === it.id} onClick={() => move(it, 'vault')}>保管庫</button>}
      {profile.characters.filter((c) => c.id !== it.owner).map((c) => (
        <button disabled={busy === it.id} onClick={() => move(it, c.id)}>{CLASS_NAMES[c.classType]}</button>
      ))}
    </div>
    {moveMsg?.id === it.id && <p class="status">{moveMsg.msg}</p>}
    <div class="row">
      <button onClick={() => tag(it.id, tagMap[it.id] === 'junk' ? null : 'junk')}>{tagMap[it.id] === 'junk' ? '分解マーク解除' : '分解マーク'}</button>
      <button onClick={() => tag(it.id, tagMap[it.id] === 'keep' ? null : 'keep')}>{tagMap[it.id] === 'keep' ? '「残す」解除' : '残す'}</button>
      <button class="ghost" disabled={busy === it.id} onClick={() => toggleLock(it)}>{it.locked ? 'ロック解除' : 'ロック'}</button>
    </div>
    </>
  );

  return (
    <section>
      <div class="panel">
        <p>保管庫: <strong>{vaultCount}</strong> 個 / 分解候補: 武器 {weaponCands.length} · 防具 {armorCands.size}</p>
        <div class="row">
          <button disabled={busy === 'junk'} onClick={() => { setJunkMsg(''); setJunkErr([]); setJunkPlan(planJunk(profile, (i) => tagMap[i.id] === 'junk')); }}>分解マーク品をキャラへ集める</button>
          {junkMsg && <span class="status">{junkMsg}</span>}
        </div>
        {junkErr.length > 0 && <ul class="error">{junkErr.map((e) => <li>{e}</li>)}</ul>}
        {junkPlan && (
          <div class="card">
            <p>分解マーク品をキャラへ移してロックを解除し、それ以外の未装備の武器・防具を保管庫へ入れます。移動先は、防具はそれを装備できない別クラスのキャラを優先し、武器は最後に遊んだキャラ以外を優先します。</p>
            <ul>
              <li>保管庫へ入れる: {junkPlan.toVault.length} 個</li>
              {charOrder(profile).map((c) => {
                const n = junkPlan.toChar.filter((t) => t.to === c.id).length;
                return n > 0 && <li>{CLASS_NAMES[c.classType]}へ移す分解マーク品: {n} 個</li>;
              })}
              <li>ロック解除: {junkPlan.unlock.length} 個</li>
              {junkPlan.noRoom.length > 0 && <li class="error">キャラの枠に空きがなく保管庫に残る分解マーク品: {junkPlan.noRoom.length} 個</li>}
            </ul>
            <p class="muted">装備中のアイテムは動かしません。</p>
            <div class="row">
              <button class="primary" disabled={busy === 'junk'} onClick={runJunkPlan}>実行</button>
              <button class="ghost" disabled={busy === 'junk'} onClick={() => setJunkPlan(null)}>やめる</button>
            </div>
          </div>
        )}
        <div class="row">
          <button class={kind === 'armor' ? 'on' : ''} onClick={() => setKind('armor')}>防具</button>
          <button class={kind === 'exoticClass' ? 'on' : ''} onClick={() => setKind('exoticClass')}>エキゾクラスアイテム</button>
          <button class={kind === 'weapons' ? 'on' : ''} onClick={() => setKind('weapons')}>武器(同名)</button>
          <button class={kind === 'ergo' ? 'on' : ''} onClick={() => setKind('ergo')}>エルゴ・スム</button>
          <button class={kind === 'auto' ? 'on' : ''} onClick={() => setKind('auto')}>目標数まで自動抽出</button>
        </div>
        {kind !== 'auto' && (
        <div class="row">
          {(kind === 'armor' || kind === 'exoticClass') && (
            <div class="char-tabs">{CLASS_NAMES.map((n, i) => <button class={cls === i ? 'on' : ''} onClick={() => setCls(i)}>{n}</button>)}</div>
          )}
          <label class="check"><input type="checkbox" checked={vaultOnly} onChange={(e) => setVaultOnly(e.currentTarget.checked)} /> 保管庫のみ</label>
          <label class="check"><input type="checkbox" checked={hideLocked} onChange={(e) => setHideLocked(e.currentTarget.checked)} /> ロック中を隠す</label>
          {kind === 'armor' && <label class="check"><input type="checkbox" checked={candOnly} onChange={(e) => setCandOnly(e.currentTarget.checked)} /> 分解候補のみ</label>}
        </div>
        )}
        {kind === 'armor' && (
          <div class="row">
            <select value={archF} onChange={(e) => setArchF(e.currentTarget.value)}>
              <option value="">全アーキタイプ</option>{archetypes.map(([a, st]) => <option value={a}>{a}({st})</option>)}
            </select>
            <select value={thirdF} onChange={(e) => setThirdF(Number(e.currentTarget.value))}>
              <option value={-1}>第3: すべて</option>{STATS.map((st, i) => <option value={i}>第3: {st.name}</option>)}
            </select>
            <select value={tuneF} onChange={(e) => setTuneF(Number(e.currentTarget.value))}>
              <option value={-1}>チューニング: すべて</option>{STATS.map((st, i) => <option value={i}>チューニング: {st.name}</option>)}
            </select>
            <select value={slotF} onChange={(e) => setSlotF(Number(e.currentTarget.value))}>
              <option value={0}>全部位</option>{ARMOR_BUCKETS.map((b) => <option value={b}>{SLOT_NAMES[b]}</option>)}
            </select>
            <span class="muted">{armorList.length}件</span>
          </div>
        )}
        {kind === 'armor' && <p class="muted">セット → 部位 → アーキタイプ → 第3ステータス → チューニングの順に並べています。この3要素とセット・部位がすべて同じ防具の中で、ティアと合計が一番良い1つ以外を分解候補にします(MODは考慮しません)。</p>}
        {kind === 'exoticClass' && <p class="muted">パークの組み合わせが同じものが2つ以上あると「重複」と表示します。</p>}
      </div>

      {kind === 'armor' && (
        <div>
          {armorList.length === 0 && <p class="muted">該当する防具がありません。</p>}
          {armorList.length > 0 && (
            <div class="row">
              <button class="ghost" onClick={() => setOpenKeys(new Set(armorGroups.flatMap((g) => [g.name, ...g.slots.map((s) => `${g.name}|${s.slot}`)])))}>すべて開く</button>
              <button class="ghost" onClick={() => setOpenKeys(new Set())}>すべて閉じる</button>
            </div>
          )}
          {armorGroups.map((g) => {
            const gOpen = openKeys.has(g.name);
            const gCand = g.slots.reduce((n, s) => n + s.rows.filter((r) => isCand(r.item)).length, 0);
            return (
              <div class="group">
                <button class="group-head" onClick={() => toggleKey(g.name)}>
                  <span>{gOpen ? '▾' : '▸'} {g.name}</span>
                  <span class="muted">{g.slots.reduce((n, s) => n + s.rows.length, 0)}{gCand ? ` · 候補${gCand}` : ''}</span>
                </button>
                {gOpen && g.slots.map((sl) => {
                  const k = `${g.name}|${sl.slot}`;
                  const sOpen = openKeys.has(k);
                  const sCand = sl.rows.filter((r) => isCand(r.item)).length;
                  return (
                    <div class="subgroup">
                      <button class="group-head sub" onClick={() => toggleKey(k)}>
                        <span>{sOpen ? '▾' : '▸'} {SLOT_NAMES[sl.slot]}</span>
                        <span class="muted">{sl.rows.length}{sCand ? ` · 候補${sCand}` : ''}</span>
                      </button>
                      {sOpen && (
                        <div class="list">
                          {sl.rows.map(({ item: it, key }) => {
                            const cand = isCand(it) ? armorCands.get(it.id) : undefined;
                            return (
                              <div class={['card', cand ? 'cand' : '', tagMap[it.id] === 'junk' ? 'junk' : ''].join(' ')}>
                                <ItemTile item={it} onClick={() => setDetail(it)} extra={<div class="tile-sub">{ownerLabel(it, profile.characters)}{it.equipped ? '(装備中)' : ''}{tagMap[it.id] === 'keep' ? <span class="badge">残す</span> : null}{used.has(it.id) ? <span class="badge">ロードアウト使用中</span> : null}</div>} />
                                <div class="armor-key">
                                  <span class="tag-arch">{key.arch || '—'}<small class="arch-stats">({statName(key.primary)}・{statName(key.secondary)})</small></span>
                                  <span>第3: <strong>{statName(key.third)}</strong></span>
                                  <span>チューニング: <strong>{statName(key.tuning)}</strong></span>
                                  <span class="muted">合計 {total(it)}</span>
                                </div>
                                {cand && <small class="warn">分解候補: {cand.reason}</small>}
                                {actions(it)}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {kind === 'auto' && <AutoCleanup profile={profile} manifest={manifest} onTagged={() => setTagMap(tagStore.all())} />}

      {kind === 'exoticClass' && (
        <div class="list">
          {exoticClass.length === 0 && <p class="muted">このクラスのエキゾクラスアイテムはありません。</p>}
          {exoticClass.map((it) => {
            const combo = (it.exoticPerks ?? []).map((h) => manifest.items[h]?.n).sort().join('+');
            const dup = (perkCount.get(combo) ?? 0) > 1;
            const cand = armorCands.get(it.id);
            return (
              <div class={['card', dup ? 'cand' : '', tagMap[it.id] === 'junk' ? 'junk' : ''].join(' ')}>
                <ItemTile item={it} onClick={() => setDetail(it)} extra={<div class="tile-sub">{ownerLabel(it, profile.characters)}{it.equipped ? '(装備中)' : ''}</div>} />
                {(() => { const key = armorKey(it, manifest); return (
                  <div class="armor-key">
                    <span class="tag-arch">{key.arch || '—'}<small class="arch-stats">({statName(key.primary)}・{statName(key.secondary)})</small></span>
                    <span>第3: <strong>{statName(key.third)}</strong></span>
                    <span>チューニング: <strong>{statName(key.tuning)}</strong></span>
                    <span class="muted">合計 {total(it)}</span>
                  </div>
                ); })()}
                <div class="row">
                  {(it.exoticPerks ?? []).map((h) => <span class="perk" title={manifest.items[h]?.d}><Icon def={manifest.items[h]} size={24} /> {manifest.items[h]?.n}</span>)}
                  {dup && <span class="badge">重複 ×{perkCount.get(combo)}</span>}
                </div>
                {cand && <small class="warn">分解候補: {cand.reason}</small>}
                {actions(it)}
              </div>
            );
          })}
        </div>
      )}

      {kind === 'weapons' && (
        <div>
          <p class="muted">同名の武器が2つ以上あるものを、パークに関係なくすべて表示します({weaponGroups.length}種)。茶色の枠は、パークが他の個体に含まれている分解候補です。</p>
          {weaponGroups.map((g) => (
            <div class="group">
              <h2>{g.name} <small class="muted">×{g.count} · {g.items[0].def.tn}</small></h2>
              <div class="list">
                {g.items.map((w) => {
                  const reason = candReason.get(w.id);
                  return (
                    <div class={['card', reason ? 'cand' : '', tagMap[w.id] === 'junk' ? 'junk' : ''].join(' ')}>
                      <ItemTile item={w} onClick={() => setDetail(w)} extra={<div class="tile-sub">{ownerLabel(w, profile.characters)}{w.equipped ? '(装備中)' : ''}{tagMap[w.id] === 'keep' ? <span class="badge">残す</span> : null}{used.has(w.id) ? <span class="badge">ロードアウト使用中</span> : null}</div>} />
                      {perkCols(w)}
                      {reason && <small class="warn">分解候補: {reason}</small>}
                      {actions(w)}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {kind === 'ergo' && (
        <div class="list">
          <p class="muted">フレームとメインパークの組み合わせ順に並べ、同じ組み合わせが2本以上あるものに印を付けます。</p>
          {ergo.length === 0 && <p class="muted">エルゴ・スムを持っていません。</p>}
          {ergo.sort((a, b) => ergoKey(a).localeCompare(ergoKey(b), 'ja')).map((w) => {
            const n = ergoCount.get(ergoKey(w)) ?? 0;
            const p = ergoParts(w);
            const val = (h?: number) => h ? <span class="ergo-val" title={manifest.items[h]?.d}><Icon def={manifest.items[h]} size={32} /> {manifest.items[h]?.n}</span> : <span class="muted">—</span>;
            return (
              <div class={['card', n > 1 ? 'cand' : '', tagMap[w.id] === 'junk' ? 'junk' : ''].join(' ')}>
                <ItemTile item={w} onClick={() => setDetail(w)} extra={<div class="tile-sub">{ownerLabel(w, profile.characters)}{w.equipped ? '(装備中)' : ''}</div>} />
                <div class="ergo-row">
                  <div class="ergo-box"><small class="muted">フレーム</small>{val(p.frame)}</div>
                  <div class="ergo-box"><small class="muted">メインパーク</small>{val(p.main)}</div>
                </div>
                {(() => {
                  const cols = (w.perkColumns ?? []).filter((c) => !c.some((h) => h === p.frame || h === p.main || /トランセンデンス|決闘者|Transcendent/i.test(manifest.items[h]?.n ?? '')));
                  const cur = new Set(w.plugs ?? []);
                  const label = (pc?: string) => pc === 'blades' ? '刃' : pc === 'guards' ? 'ガード' : pc === 'origins' ? '起源' : 'パーク';
                  return cols.length > 0 && cols.map((c) => (
                    <div class="ergo-others">
                      <small class="muted">{label(manifest.items[c[0]]?.pc)}({c.length}種)</small>
                      {c.map((h) => <span class={'perk-chip' + (cur.has(h) ? ' on' : '')} title={manifest.items[h]?.d}><Icon def={manifest.items[h]} size={20} /> {manifest.items[h]?.n}</span>)}
                    </div>
                  ));
                })()}
                {n > 1 && <div class="dup-mark">⚠ フレームとメインパークが同じものが {n} 本あります</div>}
                {actions(w)}
              </div>
            );
          })}
        </div>
      )}
      {detail && <ItemDetail item={detail} manifest={manifest} profile={profile} onClose={() => setDetail(null)} />}
    </section>
  );
}
