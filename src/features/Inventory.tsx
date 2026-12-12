import { useMemo, useState } from 'preact/hooks';
import { ARMOR_BUCKETS, BUNGIE, CLASS_NAMES, SLOT_NAMES, STATS, TIER_EXOTIC, WEAPON_BUCKETS } from '../config';
import { moveItem, setLock } from '../api/actions';
import { tags as tagStore, type Tag } from '../store';
import type { Item, Manifest, Profile } from '../types';
import { Icon, ItemTile, ownerLabel } from '../ui';
import { matchesWish, norm, wishes } from '../wish';

type Kind = 'all' | 'weapon' | 'armor';
type Sort = 'name' | 'power' | 'tier' | 'stats';
const PAGE = 60;

export function Inventory({ profile, manifest }: { profile: Profile; manifest: Manifest }) {
  const [text, setText] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [slot, setSlot] = useState(0);
  const [loc, setLoc] = useState('all');
  const [element, setElement] = useState(0);
  const [cls, setCls] = useState(-1);
  const [flag, setFlag] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [tagMap, setTagMap] = useState<Record<string, Tag>>(tagStore.all());
  const [, force] = useState(0);
  const [busy, setBusy] = useState<{ id: string; msg: string } | null>(null);
  const move = async (it: Item, to: string) => {
    setBusy({ id: it.id, msg: '移動中…' });
    try { await moveItem(profile, it, to, (msg) => setBusy({ id: it.id, msg })); setBusy(null); }
    catch (e: any) { setBusy({ id: it.id, msg: e.message }); }
    force((x) => x + 1);
  };

  const wishList = useMemo(() => wishes.all(), []);
  // 検索用テキスト(名前・武器種・パーク名・セット名・属性・場所)を事前に作る
  const index = useMemo(() => {
    const m = new Map<string, string>();
    for (const it of profile.items) {
      const parts = [it.def.n, it.def.tn ?? '', ownerLabel(it, profile.characters)];
      if (it.perkColumns) for (const c of it.perkColumns) for (const h of c) parts.push(manifest.items[h]?.n ?? '');
      if (it.def.set) parts.push(manifest.sets[it.def.set]?.n ?? '');
      if (it.damageType) parts.push(manifest.damage?.[it.damageType]?.n ?? '');
      m.set(it.id, norm(parts.join(' ')));
    }
    return m;
  }, [profile, manifest]);
  const wishHit = useMemo(() => {
    const s = new Set<string>();
    for (const it of profile.items) if (it.perkColumns && wishList.some((w) => matchesWish(it, w, manifest))) s.add(it.id);
    return s;
  }, [profile, manifest, wishList]);
  const elements = useMemo(() => [...new Set(profile.items.map((i) => i.damageType))]
    .filter((d): d is number => !!d && !!manifest.damage?.[d]), [profile, manifest]);

  const tokens = norm(text).split(/\s+/).filter(Boolean);
  const list = useMemo(() => {
    const r = profile.items.filter((it) => {
      if (kind === 'weapon' && !it.perkColumns) return false;
      if (kind === 'armor' && !it.stats) return false;
      if (slot && it.slot !== slot) return false;
      if (loc === 'vault' && it.owner !== 'vault') return false;
      if (loc !== 'all' && loc !== 'vault' && it.owner !== loc) return false;
      if (element && it.damageType !== element) return false;
      if (cls >= 0 && it.stats && it.def.c !== cls) return false;
      if (flag === 'exotic' && it.def.t !== TIER_EXOTIC) return false;
      if (flag === 'wish' && !wishHit.has(it.id)) return false;
      if (flag === 'junk' && tagMap[it.id] !== 'junk') return false;
      if (flag === 'locked' && !it.locked) return false;
      if (flag === 'unlocked' && it.locked) return false;
      const idx = index.get(it.id)!;
      return tokens.every((t) => idx.includes(t));
    });
    const total = (i: Item) => (i.stats ?? []).reduce((a, b) => a + b, 0);
    r.sort((a, b) =>
      sort === 'power' ? b.power - a.power :
      sort === 'tier' ? b.gearTier - a.gearTier || a.def.n.localeCompare(b.def.n, 'ja') :
      sort === 'stats' ? total(b) - total(a) :
      a.def.n.localeCompare(b.def.n, 'ja'));
    return r;
  }, [profile, kind, slot, loc, element, cls, flag, sort, text, tagMap, wishHit]);

  const slots = kind === 'weapon' ? WEAPON_BUCKETS : kind === 'armor' ? ARMOR_BUCKETS : [...WEAPON_BUCKETS, ...ARMOR_BUCKETS];
  const tag = (id: string, t: Tag | null) => { tagStore.set(id, t); setTagMap(tagStore.all()); };

  return (
    <section>
      <div class="panel">
        <input value={text} onInput={(e) => { setText(e.currentTarget.value); setShown(PAGE); }}
          placeholder="名前・武器種・パーク・セット名など(スペースで複数条件)" />
        <div class="row">
          <select value={kind} onChange={(e) => { setKind(e.currentTarget.value as Kind); setSlot(0); }}>
            <option value="all">武器と防具</option><option value="weapon">武器</option><option value="armor">防具</option>
          </select>
          <select value={slot} onChange={(e) => setSlot(Number(e.currentTarget.value))}>
            <option value={0}>全スロット</option>
            {slots.map((b) => <option value={b}>{SLOT_NAMES[b]}</option>)}
          </select>
          <select value={loc} onChange={(e) => setLoc(e.currentTarget.value)}>
            <option value="all">全ての場所</option><option value="vault">保管庫</option>
            {profile.characters.map((c) => <option value={c.id}>{CLASS_NAMES[c.classType]}</option>)}
          </select>
          {kind !== 'armor' && (
            <select value={element} onChange={(e) => setElement(Number(e.currentTarget.value))}>
              <option value={0}>全属性</option>
              {elements.map((d) => <option value={d}>{manifest.damage![d].n}</option>)}
            </select>
          )}
          {kind === 'armor' && (
            <select value={cls} onChange={(e) => setCls(Number(e.currentTarget.value))}>
              <option value={-1}>全クラス</option>
              {CLASS_NAMES.map((n, i) => <option value={i}>{n}</option>)}
            </select>
          )}
          <select value={flag} onChange={(e) => setFlag(e.currentTarget.value)}>
            <option value="">絞り込みなし</option>
            <option value="exotic">エキゾのみ</option>
            <option value="wish">ウィッシュ一致</option>
            <option value="junk">分解マーク</option>
            <option value="locked">ロック中</option>
            <option value="unlocked">未ロック</option>
          </select>
          <select value={sort} onChange={(e) => setSort(e.currentTarget.value as Sort)}>
            <option value="name">名前順</option><option value="power">パワー順</option>
            <option value="tier">ティア順</option><option value="stats">ステータス合計順</option>
          </select>
        </div>
      </div>
      <p class="muted">{list.length}件 / 全{profile.items.length}件</p>
      <div class="list">
        {list.slice(0, shown).map((it) => (
          <div class={tagMap[it.id] === 'junk' ? 'card junk' : 'card'}>
            <ItemTile item={it} onClick={() => setOpen(open === it.id ? null : it.id)} extra={
              <div class="tile-sub">
                {it.damageType && manifest.damage?.[it.damageType]?.i ? <img class="dmg" src={BUNGIE + manifest.damage[it.damageType].i} alt="" /> : null}
                {ownerLabel(it, profile.characters)}{it.equipped ? '(装備中)' : ''}
                {it.def.set ? ` · ${manifest.sets[it.def.set]?.n ?? ''}` : ''}
                {wishHit.has(it.id) ? <span class="badge">★ウィッシュ</span> : null}
                {tagMap[it.id] === 'keep' ? <span class="badge">残す</span> : null}
              </div>} />
            {it.stats && <div class="stats">{STATS.map((s, i) => <span class="stat"><small>{s.name}</small> {it.stats![i]}</span>)}
              <span class="stat"><small>合計</small> {it.stats.reduce((a, b) => a + b, 0)}</span></div>}
            {open === it.id && (
              <>
                {it.perkColumns && (
                  <div class="perk-cols">
                    {it.perkColumns.map((col) => (
                      <div class="perk-col">{col.map((h) => {
                        const d = manifest.items[h];
                        const hit = tokens.length > 0 && d && tokens.some((t) => norm(d.n).includes(t));
                        return <span class={hit ? 'perk hit' : 'perk'} title={d?.d}><Icon def={d} size={22} /> {d?.n}</span>;
                      })}</div>
                    ))}
                  </div>
                )}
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
      {list.length > shown && <button class="more" onClick={() => setShown(shown + PAGE)}>もっと見る(残り{list.length - shown}件)</button>}
    </section>
  );
}
