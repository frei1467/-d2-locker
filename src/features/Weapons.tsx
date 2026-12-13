import { useMemo, useState } from 'preact/hooks';
import { BREAKERS, CLASS_NAMES, DAMAGE_ORDER, SLOT_NAMES, TIER_EXOTIC, WEAPON_BUCKETS } from '../config';
import { moveItem, setLock } from '../api/actions';
import { tags as tagStore, type Tag } from '../store';
import type { Item, Manifest, Profile } from '../types';
import { DmgBreaker, Icon, ItemTile, ownerLabel } from '../ui';
import { matchesWish, norm, wishes } from '../wish';

type Sort = 'standard' | 'power' | 'tier';

export function Weapons({ profile, manifest }: { profile: Profile; manifest: Manifest }) {
  const [text, setText] = useState('');
  const [slot, setSlot] = useState(0);
  const [loc, setLoc] = useState('all');
  const [element, setElement] = useState(0);
  const [breaker, setBreaker] = useState(0);
  const [flag, setFlag] = useState('');
  const [sort, setSort] = useState<Sort>('standard');
  const [openItem, setOpenItem] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [tagMap, setTagMap] = useState<Record<string, Tag>>(tagStore.all());
  const [, force] = useState(0);
  const [busy, setBusy] = useState<{ id: string; msg: string } | null>(null);

  const weapons = useMemo(() => profile.items.filter((i) => i.perkColumns), [profile]);
  const wishList = useMemo(() => wishes.all(), []);
  const frameName = (i: Item) => (i.frame ? manifest.items[i.frame]?.n : '') ?? '';
  const index = useMemo(() => {
    const m = new Map<string, string>();
    for (const it of weapons) {
      const parts = [it.def.n, it.def.tn ?? '', ownerLabel(it, profile.characters), frameName(it)];
      for (const c of it.perkColumns!) for (const h of c) parts.push(manifest.items[h]?.n ?? '');
      if (it.damageType) parts.push(manifest.damage?.[it.damageType]?.n ?? '');
      if (it.breaker) parts.push(BREAKERS.find(([k]) => k === it.breaker)?.[1] ?? '');
      m.set(it.id, norm(parts.join(' ')));
    }
    return m;
  }, [weapons, manifest]);
  const wishHit = useMemo(() => new Set(weapons.filter((it) => wishList.some((w) => matchesWish(it, w, manifest))).map((i) => i.id)), [weapons, manifest, wishList]);
  // 重複: レジェンダリーは同名が2つ以上(パークは問わない)、エキゾは同名かつパーク・フレームが同じものが2つ以上
  const dupKey = (it: Item) => it.def.t === TIER_EXOTIC
    ? [it.def.n, it.frame ? manifest.items[it.frame]?.n : '', ...it.perkColumns!.flat().map((h) => manifest.items[h]?.n).sort()].join('|')
    : it.def.n;
  const dupCount = useMemo(() => {
    const c = new Map<string, number>();
    for (const w of weapons) c.set(dupKey(w), (c.get(dupKey(w)) ?? 0) + 1);
    return c;
  }, [weapons, manifest]);
  const isDup = (it: Item) => (dupCount.get(dupKey(it)) ?? 0) > 1;
  const elements = DAMAGE_ORDER.filter((d) => manifest.damage?.[d]);

  const tokens = norm(text).split(/\s+/).filter(Boolean);
  const filtering = tokens.length > 0 || !!flag || !!element || !!breaker;

  const list = useMemo(() => {
    const dmgIdx = (i: Item) => { const k = DAMAGE_ORDER.indexOf(i.damageType ?? 0); return k < 0 ? 99 : k; };
    const r = weapons.filter((it) => {
      if (slot && it.slot !== slot) return false;
      if (loc === 'vault' && it.owner !== 'vault') return false;
      if (loc !== 'all' && loc !== 'vault' && it.owner !== loc) return false;
      if (element && it.damageType !== element) return false;
      if (breaker && it.breaker !== breaker) return false;
      if (flag === 'exotic' && it.def.t !== TIER_EXOTIC) return false;
      if (flag === 'wish' && !wishHit.has(it.id)) return false;
      if (flag === 'dup' && !isDup(it)) return false;
      if (flag === 'dupExotic' && !(it.def.t === TIER_EXOTIC && isDup(it))) return false;
      if (flag === 'junk' && tagMap[it.id] !== 'junk') return false;
      if (flag === 'locked' && !it.locked) return false;
      if (flag === 'unlocked' && it.locked) return false;
      const idx = index.get(it.id)!;
      return tokens.every((t) => idx.includes(t));
    });
    // 標準: スロット → 武器種 → 属性 → アーキタイプ → 名前
    r.sort((a, b) =>
      WEAPON_BUCKETS.indexOf(a.slot) - WEAPON_BUCKETS.indexOf(b.slot) ||
      (a.def.tn ?? '').localeCompare(b.def.tn ?? '', 'ja') ||
      (sort === 'power' ? b.power - a.power : 0) ||
      (sort === 'tier' ? b.gearTier - a.gearTier : 0) ||
      dmgIdx(a) - dmgIdx(b) ||
      frameName(a).localeCompare(frameName(b), 'ja') ||
      a.def.n.localeCompare(b.def.n, 'ja'));
    return r;
  }, [weapons, slot, loc, element, breaker, flag, sort, text, tagMap, wishHit]);

  // スロット → 武器種 でグループ化
  const groups = useMemo(() => {
    const out: { slot: number; type: string; items: Item[] }[] = [];
    for (const it of list) {
      const last = out[out.length - 1];
      if (last && last.slot === it.slot && last.type === (it.def.tn ?? '')) last.items.push(it);
      else out.push({ slot: it.slot, type: it.def.tn ?? '', items: [it] });
    }
    return out;
  }, [list]);

  const toggleGroup = (k: string) => {
    const s = new Set(openGroups);
    s.has(k) ? s.delete(k) : s.add(k);
    setOpenGroups(s);
  };
  const tag = (id: string, t: Tag | null) => { tagStore.set(id, t); setTagMap(tagStore.all()); };
  const move = async (it: Item, to: string) => {
    setBusy({ id: it.id, msg: '移動中…' });
    try { await moveItem(profile, it, to, (msg) => setBusy({ id: it.id, msg })); setBusy(null); }
    catch (e: any) { setBusy({ id: it.id, msg: e.message }); }
    force((x) => x + 1);
  };

  let lastSlot = 0;
  return (
    <section>
      <div class="panel">
        <input value={text} onInput={(e) => setText(e.currentTarget.value)}
          placeholder="名前・武器種・パーク・アーキタイプなど(スペースで複数条件)" />
        <div class="row">
          <select value={slot} onChange={(e) => setSlot(Number(e.currentTarget.value))}>
            <option value={0}>全スロット</option>
            {WEAPON_BUCKETS.map((b) => <option value={b}>{SLOT_NAMES[b]}</option>)}
          </select>
          <select value={loc} onChange={(e) => setLoc(e.currentTarget.value)}>
            <option value="all">全ての場所</option><option value="vault">保管庫</option>
            {profile.characters.map((c) => <option value={c.id}>{CLASS_NAMES[c.classType]}</option>)}
          </select>
          <select value={element} onChange={(e) => setElement(Number(e.currentTarget.value))}>
            <option value={0}>全属性</option>
            {elements.map((d) => <option value={d}>{manifest.damage![d].n}</option>)}
          </select>
          <select value={breaker} onChange={(e) => setBreaker(Number(e.currentTarget.value))}>
            <option value={0}>チャンピオン指定なし</option>
            {BREAKERS.map(([k, n]) => <option value={k}>{n}</option>)}
          </select>
          <select value={flag} onChange={(e) => setFlag(e.currentTarget.value)}>
            <option value="">絞り込みなし</option>
            <option value="exotic">エキゾのみ</option>
            <option value="wish">ウィッシュ一致</option>
            <option value="dup">重複(エキゾはパーク一致のみ)</option>
            <option value="dupExotic">エキゾのパーク重複</option>
            <option value="junk">分解マーク</option>
            <option value="locked">ロック中</option>
            <option value="unlocked">未ロック</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.currentTarget.value as Sort)}>
            <option value="standard">標準の並び</option>
            <option value="power">武器種内でパワー順</option>
            <option value="tier">武器種内でティア順</option>
          </select>
        </div>
        <div class="row">
          <button class="ghost" onClick={() => setOpenGroups(new Set(groups.map((g) => `${g.slot}|${g.type}`)))}>すべて開く</button>
          <button class="ghost" onClick={() => setOpenGroups(new Set())}>すべて閉じる</button>
          <span class="muted">{list.length}件 / 全{weapons.length}件</span>
        </div>
      </div>

      {groups.map((g) => {
        const key = `${g.slot}|${g.type}`;
        const open = openGroups.has(key) || (filtering && list.length <= 40);
        const header = g.slot !== lastSlot ? <h2>{SLOT_NAMES[g.slot]}</h2> : null;
        lastSlot = g.slot;
        return (
          <>
            {header}
            <div class="group">
              <button class="group-head" onClick={() => toggleGroup(key)}>
                <span>{open ? '▾' : '▸'} {g.type}</span><span class="muted">{g.items.length}</span>
              </button>
              {open && (
                <div class="list">
                  {g.items.map((it) => (
                    <div class={tagMap[it.id] === 'junk' ? 'card junk' : 'card'}>
                      <ItemTile item={it} onClick={() => setOpenItem(openItem === it.id ? null : it.id)} extra={
                        <div class="tile-sub">
                          <DmgBreaker m={manifest} dmg={it.damageType} breaker={it.breaker} />{frameName(it)} · {ownerLabel(it, profile.characters)}{it.equipped ? '(装備中)' : ''}
                          {wishHit.has(it.id) ? <span class="badge">★ウィッシュ</span> : null}{isDup(it) ? <span class="badge">重複×{dupCount.get(dupKey(it))}</span> : null}
                          {tagMap[it.id] === 'keep' ? <span class="badge">残す</span> : null}
                        </div>} />
                      {openItem === it.id && (
                        <>
                          <div class="perk-cols">
                            {it.perkColumns!.map((col) => (
                              <div class="perk-col">{col.map((h) => {
                                const d = manifest.items[h];
                                const hit = tokens.length > 0 && d && tokens.some((t) => norm(d.n).includes(t));
                                return <span class={hit ? 'perk hit' : 'perk'} title={d?.d}><Icon def={d} size={22} /> {d?.n}</span>;
                              })}</div>
                            ))}
                          </div>
                          <div class="row">
                            <span class="muted">移動:</span>
                            {it.owner !== 'vault' && <button disabled={busy?.id === it.id} onClick={() => move(it, 'vault')}>保管庫</button>}
                            {profile.characters.filter((c) => c.id !== it.owner).map((c) => (
                              <button disabled={busy?.id === it.id} onClick={() => move(it, c.id)}>{CLASS_NAMES[c.classType]}</button>
                            ))}
                          </div>
                          {busy?.id === it.id && <p class="status">{busy.msg}</p>}
                          <div class="row">
                            <button onClick={() => tag(it.id, tagMap[it.id] === 'junk' ? null : 'junk')}>{tagMap[it.id] === 'junk' ? '分解マーク解除' : '分解マーク'}</button>
                            <button onClick={() => tag(it.id, tagMap[it.id] === 'keep' ? null : 'keep')}>{tagMap[it.id] === 'keep' ? '「残す」解除' : '残す'}</button>
                            <button class="ghost" onClick={async () => {
                              try { await setLock(profile, it, !it.locked); force((x) => x + 1); } catch (e: any) { alert(e.message); }
                            }}>{it.locked ? 'ロック解除' : 'ロック'}</button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        );
      })}
    </section>
  );
}
