import { useMemo, useState } from 'preact/hooks';
import { BREAKERS, SLOT_NAMES, WEAPON_BUCKETS } from '../config';
import type { DefItem, Manifest, Profile, Wish } from '../types';
import { DmgBreaker, Icon, Modal } from '../ui';
import { canAssign, matchesWish, norm, wishes } from '../wish';

interface CatalogWeapon { hash: number; def: DefItem; cols: string[][]; colHashes: number[][]; search: string }
const AMMO = ['', 'プライマリ', 'スペシャル', 'ヘビー'];
const LIMIT = 40;

function buildCatalog(m: Manifest): CatalogWeapon[] {
  // 同名の武器はシーズンごとに別定義があるので、一番新しい版(定義の追加順が最後のもの)だけを残す
  const latest = new Map<string, [string, DefItem]>();
  for (const [h, d] of Object.entries(m.items)) {
    if (d.y !== 3 || !d.pk || !d.cl || (d.t ?? 0) < 5) continue;
    const cur = latest.get(d.n);
    if (!cur || (d.ix ?? 0) > (cur[1].ix ?? 0)) latest.set(d.n, [h, d]);
  }
  const out: CatalogWeapon[] = [];
  for (const [h, d] of latest.values()) {
    const colHashes = d.pk!.map((col) => {
      // 強化版などの同名パークは1つにまとめる
      const byName = new Map<string, number>();
      for (const p of col) { const n = m.items[p]?.n; if (n && !byName.has(n)) byName.set(n, p); }
      return [...byName.values()];
    });
    const cols = colHashes.map((c) => c.map((p) => m.items[p].n));
    out.push({ hash: Number(h), def: d, cols, colHashes, search: norm(`${d.n} ${d.tn ?? ''}`) });
  }
  return out.sort((a, b) => a.def.n.localeCompare(b.def.n, 'ja'));
}

export function Wishlist({ profile, manifest }: { profile: Profile; manifest: Manifest }) {
  const catalog = useMemo(() => buildCatalog(manifest), [manifest]);
  const weaponTypes = useMemo(() => [...new Set(catalog.map((c) => c.def.tn ?? ''))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ja')), [catalog]);
  const elements = useMemo(() => [...new Set(catalog.map((c) => c.def.dm))].filter((d): d is number => !!d && !!manifest.damage?.[d]), [catalog, manifest]);
  const allPerks = useMemo(() => {
    const m = new Map<string, number>();
    // エキゾ武器にしか出ないパークは候補に出さない
    for (const c of catalog) if (c.def.t !== 6) c.colHashes.forEach((col, i) => col.forEach((h, j) => { if (!m.has(c.cols[i][j])) m.set(c.cols[i][j], h); }));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ja'));
  }, [catalog]);

  const [view, setView] = useState<'search' | 'saved'>('search');
  const [text, setText] = useState('');
  const [type, setType] = useState('');
  const [element, setElement] = useState(0);
  const [ammo, setAmmo] = useState(0);
  const [breaker, setBreaker] = useState(0);
  const [slot, setSlot] = useState(0);
  // パーク指定は「左の列」「右の列」の2枠。枠内は「どれか」、枠同士は「かつ」。どちらの列かは判定で区別しない
  const [perkGroups, setPerkGroups] = useState<string[][]>([[], []]);
  const perks = perkGroups.flat();
  const [shown, setShown] = useState(LIMIT);
  const [editing, setEditing] = useState<{ w: CatalogWeapon; sel: string[][]; note: string; id?: string } | null>(null);
  const [saved, setSaved] = useState<Wish[]>(wishes.all());

  const persist = (list: Wish[]) => { wishes.save(list); setSaved(list); };

  // 武器種などの絞り込みに合う武器に出るパーク(一覧から選ぶ用)
  const listPerks = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of catalog) {
      if (c.def.t === 6) continue;
      if (type && c.def.tn !== type) continue;
      if (element && c.def.dm !== element) continue;
      if (ammo && c.def.am !== ammo) continue;
      if (slot && c.def.b !== slot) continue;
      c.colHashes.forEach((col, i) => col.forEach((h, j) => { if (!m.has(c.cols[i][j])) m.set(c.cols[i][j], h); }));
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ja'));
  }, [catalog, type, element, ammo, slot]);

  const results = useMemo(() => {
    const t = norm(text).split(/\s+/).filter(Boolean);
    if (!t.length && !type && !element && !ammo && !slot && !breaker && !perks.length) return [];
    return catalog.filter((c) => {
      if (type && c.def.tn !== type) return false;
      if (element && c.def.dm !== element) return false;
      if (ammo && c.def.am !== ammo) return false;
      if (slot && c.def.b !== slot) return false;
      if (breaker && c.def.bk !== breaker) return false;
      if (!t.every((x) => c.search.includes(x))) return false;
      if (perks.length && !canAssign(perkGroups, c.cols.map((col) => new Set(col)))) return false;
      return true;
    });
  }, [catalog, text, type, element, ammo, slot, breaker, perkGroups]);

  const ownedCount = (name: string) => profile.items.filter((i) => i.def.n === name).length;
  const openEditor = (w: CatalogWeapon, existing?: Wish) => setEditing({
    w, id: existing?.id, note: existing?.note ?? '',
    sel: existing ? w.cols.map((_, i) => existing.cols[i] ?? []) : w.cols.map((col) => col.filter((n) => perks.includes(n))),
  });
  const saveWish = () => {
    if (!editing) return;
    const wish: Wish = { id: editing.id ?? crypto.randomUUID(), hash: editing.w.hash, name: editing.w.def.n, cols: editing.sel, note: editing.note, createdAt: new Date().toISOString() };
    persist(editing.id ? saved.map((x) => (x.id === editing.id ? wish : x)) : [...saved, wish]);
    setEditing(null);
  };


  return (
    <section>
      <div class="row">
        <button class={view === 'search' ? 'on' : ''} onClick={() => setView('search')}>武器を探す</button>
        <button class={view === 'saved' ? 'on' : ''} onClick={() => setView('saved')}>保存済み({saved.length})</button>
      </div>

      {editing && (
        <div class="panel editor">
          <div class="row between">
            <span class="row"><Icon def={editing.w.def} /> <strong>{editing.w.def.n}</strong> <DmgBreaker m={manifest} dmg={editing.w.def.dm} breaker={editing.w.def.bk} /></span>
            <button class="ghost" onClick={() => setEditing(null)}>✕</button>
          </div>
          <p class="muted">欲しいパークをタップ(同じ列で複数選ぶと「どれか1つ」)。何も選ばない列は何でも可。</p>
          <div class="perk-cols">
            {editing.w.colHashes.map((col, ci) => (
              <div class="perk-col">{col.map((h) => {
                const n = manifest.items[h].n;
                const on = editing.sel[ci].includes(n);
                return (
                  <button class={on ? 'perk-btn on' : 'perk-btn'} title={manifest.items[h].d} onClick={() => {
                    const sel = editing.sel.map((c) => [...c]);
                    sel[ci] = on ? sel[ci].filter((x) => x !== n) : [...sel[ci], n];
                    setEditing({ ...editing, sel });
                  }}><Icon def={manifest.items[h]} size={22} /> {n}</button>
                );
              })}</div>
            ))}
          </div>
          <input value={editing.note} onInput={(e) => setEditing({ ...editing, note: e.currentTarget.value })} placeholder="メモ(PvP用など)" />
          <div class="row"><button class="primary" onClick={saveWish}>{editing.id ? '更新' : 'ウィッシュリストに保存'}</button></div>
        </div>
      )}

      {view === 'search' && (
        <>
          <div class="panel">
            <input value={text} onInput={(e) => { setText(e.currentTarget.value); setShown(LIMIT); }} placeholder="武器名・武器種" />
            <div class="row">
              <select value={type} onChange={(e) => setType(e.currentTarget.value)}>
                <option value="">全武器種</option>{weaponTypes.map((t) => <option>{t}</option>)}
              </select>
              <select value={element} onChange={(e) => setElement(Number(e.currentTarget.value))}>
                <option value={0}>全属性</option>{elements.map((d) => <option value={d}>{manifest.damage![d].n}</option>)}
              </select>
              <select value={ammo} onChange={(e) => setAmmo(Number(e.currentTarget.value))}>
                <option value={0}>全弾薬</option>{[1, 2, 3].map((a) => <option value={a}>{AMMO[a]}</option>)}
              </select>
              <select value={slot} onChange={(e) => setSlot(Number(e.currentTarget.value))}>
                <option value={0}>全スロット</option>{WEAPON_BUCKETS.map((b) => <option value={b}>{SLOT_NAMES[b]}</option>)}
              </select>
              <select value={breaker} onChange={(e) => setBreaker(Number(e.currentTarget.value))}>
                <option value={0}>チャンピオン指定なし</option>{BREAKERS.map(([k, n]) => <option value={k}>{n}</option>)}
              </select>
            </div>
            <div class="perk-boxes">
              {['左の列', '右の列'].map((label, gi) => (
                <PerkBox label={label} allPerks={allPerks} listPerks={listPerks} manifest={manifest} value={perkGroups[gi]}
                  onChange={(v) => setPerkGroups(perkGroups.map((g, i) => (i === gi ? v : g)))} />
              ))}
            </div>
            <p class="muted">2つの枠の両方に当てはまる武器を探します(枠の中で複数選ぶと「どれか」)。左右どちらの列にあるかは区別しません。</p>
          </div>
          <p class="muted">{results.length ? `${results.length}件` : '条件を入れると、ゲーム内の武器から検索します'}</p>
          <div class="list">
            {results.slice(0, shown).map((c) => (
              <div class="card" onClick={() => openEditor(c)}>
                <div class="tile">
                  <Icon def={c.def} />
                  <div class="tile-body">
                    <div class={c.def.t === 6 ? 'tile-name exotic-text' : 'tile-name'}>{c.def.n}</div>
                    <div class="tile-sub"><DmgBreaker m={manifest} dmg={c.def.dm} breaker={c.def.bk} />{c.def.tn} · {AMMO[c.def.am ?? 0]}{ownedCount(c.def.n) ? ` · 所持${ownedCount(c.def.n)}` : ''}</div>
                    {perks.length > 0 && <div class="tile-sub">{c.cols.flat().filter((n) => perks.includes(n)).join(' / ')}</div>}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {results.length > shown && <button class="more" onClick={() => setShown(shown + LIMIT)}>もっと見る(残り{results.length - shown}件)</button>}
        </>
      )}

      {view === 'saved' && (
        <div class="list">
          {saved.length === 0 && <p class="muted">まだありません。「武器を探す」から追加してください。</p>}
          {saved.map((w) => {
            const owned = profile.items.filter((i) => matchesWish(i, w, manifest));
            const cat = catalog.find((c) => c.hash === w.hash) ?? catalog.find((c) => c.def.n === w.name);
            return (
              <div class="card">
                <div class="row between">
                  <span class="row"><Icon def={manifest.items[w.hash]} size={32} /> <strong>{w.name}</strong></span>
                  <span>
                    {cat && <button onClick={() => openEditor(cat, w)}>編集</button>}
                    <button class="ghost" onClick={() => confirm(`「${w.name}」を削除しますか?`) && persist(saved.filter((x) => x.id !== w.id))}>削除</button>
                  </span>
                </div>
                <div class="tile-sub">{w.cols.filter((c) => c.length).map((c) => c.join(' or ')).join(' + ') || 'パーク指定なし'}</div>
                {w.note && <div class="tile-sub">{w.note}</div>}
                <div class={owned.length ? 'badge' : 'muted'}>{owned.length ? `★ 手持ちに${owned.length}件一致` : '手持ちに一致なし'}</div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function PerkBox({ label, allPerks, listPerks, manifest, value, onChange }: {
  label: string; allPerks: [string, number][]; listPerks: [string, number][]; manifest: Manifest; value: string[]; onChange: (v: string[]) => void;
}) {
  const [q, setQ] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [traitsOnly, setTraitsOnly] = useState(true);
  const [lq, setLq] = useState('');
  const shown = listPerks.filter(([n, h]) => (!traitsOnly || manifest.items[h]?.pc === 'frames') && (!lq || norm(n).includes(norm(lq))));
  const sugg = q ? allPerks.filter(([n]) => norm(n).includes(norm(q)) && !value.includes(n)).slice(0, 10) : [];
  return (
    <div class="perk-box">
      <small class="muted">{label}</small>
      <div class="row nowrap">
        <input value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder={label === '左の列' ? '例: 暴れん坊' : '例: キルクリップ'} />
        <button class="tiny" onClick={() => setListOpen(true)}>一覧</button>
      </div>
      {sugg.length > 0 && (
        <div class="suggest">{sugg.map(([n, h]) => (
          <button class="chip" onClick={() => { onChange([...value, n]); setQ(''); }}><Icon def={manifest.items[h]} size={20} /> {n}</button>
        ))}</div>
      )}
      <div class="chips">{value.map((n) => <button class="chip on" onClick={() => onChange(value.filter((x) => x !== n))}>{n} ✕</button>)}</div>
      {listOpen && (
        <Modal title={`${label}のパークを選ぶ`} onClose={() => setListOpen(false)}>
          <input value={lq} onInput={(e) => setLq(e.currentTarget.value)} placeholder="一覧を絞り込み" />
          <div class="row">
            <label class="check"><input type="checkbox" checked={traitsOnly} onChange={(e) => setTraitsOnly(e.currentTarget.checked)} /> 特性パーク(3・4列目)のみ</label>
            <span class="muted">{shown.length}件 · 武器種などの絞り込みに連動</span>
          </div>
          <div class="perk-list">
            {shown.map(([n, h]) => {
              const on = value.includes(n);
              return (
                <button class={on ? 'perk-btn on' : 'perk-btn'} title={manifest.items[h]?.d}
                  onClick={() => onChange(on ? value.filter((x) => x !== n) : [...value, n])}>
                  <Icon def={manifest.items[h]} size={24} /> {n}
                </button>
              );
            })}
          </div>
          <div class="row"><button class="primary" onClick={() => setListOpen(false)}>決定({value.length})</button></div>
        </Modal>
      )}
    </div>
  );
}
