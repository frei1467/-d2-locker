import { useState } from 'preact/hooks';
import { ARMOR_BUCKETS, CLASS_NAMES, SLOT_NAMES, WEAPON_BUCKETS } from '../../config';
import type { Item, Manifest, Profile, SavedLoadout } from '../../types';
import { Icon, ItemTile, Modal, ownerLabel } from '../../ui';
import { norm } from '../../wish';
import { ModEditor, modsOf } from './ModEditor';
import { SubclassEditor, SubclassSummary, type SubclassPlan } from './SubclassEditor';

export const LOADOUT_SLOTS = [...WEAPON_BUCKETS, ...ARMOR_BUCKETS];

const toPairs = (r: Record<number, number>): [number, number][] => Object.entries(r).map(([k, v]) => [Number(k), v]);
const fromPairs = (p?: [number, number][]) => Object.fromEntries(p ?? []) as Record<number, number>;

export function LoadoutEditor({ profile, manifest, characterId, initial, onSave, onClose }: {
  profile: Profile; manifest: Manifest; characterId: string; initial: SavedLoadout;
  onSave: (l: SavedLoadout) => void; onClose: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [note, setNote] = useState(initial.note ?? '');
  const [ids, setIds] = useState<Record<number, string>>(() => {
    const m: Record<number, string> = {};
    for (const id of initial.itemIds) { const it = profile.items.find((i) => i.id === id); if (it && LOADOUT_SLOTS.includes(it.slot)) m[it.slot] = id; }
    return m;
  });
  const [sub, setSub] = useState<SubclassPlan | undefined>(initial.subclass ? { hash: initial.subclass.hash, plugs: fromPairs(initial.subclass.plugs) } : undefined);
  const [mods, setMods] = useState<Record<string, Record<number, number>>>(() =>
    Object.fromEntries(Object.entries(initial.armorMods ?? {}).map(([k, v]) => [k, fromPairs(v)])));
  const [picking, setPicking] = useState<number | null>(null);
  const [subOpen, setSubOpen] = useState(false);
  const [modItem, setModItem] = useState<Item | null>(null);
  const [query, setQuery] = useState('');
  const byId = (id?: string) => (id ? profile.items.find((i) => i.id === id) : undefined);

  const candidates = (slot: number): Item[] => profile.items
    .filter((i) => i.slot === slot && (!i.stats || i.def.c === initial.classType || i.def.c === 3))
    .filter((i) => !query || norm(i.def.n + (i.def.tn ?? '')).includes(norm(query)))
    .sort((a, b) => (b.def.t ?? 0) - (a.def.t ?? 0) || a.def.n.localeCompare(b.def.n, 'ja'));

  const save = () => {
    const itemIds = Object.values(ids);
    const armorMods = Object.fromEntries(Object.entries(mods).filter(([id]) => itemIds.includes(id)).map(([id, r]) => [id, toPairs(r)]));
    onSave({
      ...initial, name, note, itemIds,
      subclass: sub ? { hash: sub.hash, plugs: toPairs(sub.plugs) } : undefined,
      armorMods: Object.keys(armorMods).length ? armorMods : undefined,
    });
  };

  return (
    <Modal title={`ロードアウト編集(${CLASS_NAMES[initial.classType]})`} onClose={onClose}>
      <input value={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="名前" />

      <div class="loadout-section">
        <div class="row between"><strong>サブクラス</strong><button onClick={() => setSubOpen(true)}>{sub ? '変更' : '設定'}</button></div>
        {sub ? <SubclassSummary plan={sub} manifest={manifest} /> : <p class="muted">未設定(装備時にサブクラスは変えません)</p>}
      </div>

      <div class="slot-grid">
        {LOADOUT_SLOTS.map((slot) => {
          const it = byId(ids[slot]);
          const modCount = it && mods[it.id] ? Object.values(mods[it.id]).filter((h) => !it.sockets?.some((s) => s.empty === h)).length : 0;
          return (
            <div class="slot-cell">
              <button class="slot-btn" onClick={() => { setQuery(''); setPicking(slot); }} title={SLOT_NAMES[slot]}>
                {it ? <Icon def={it.def} size={44} /> : <span class="slot-empty">+</span>}
              </button>
              <small>{it ? it.def.n : SLOT_NAMES[slot]}</small>
              {it?.stats && <button class="ghost tiny" onClick={() => setModItem(it)}>MOD{mods[it.id] ? `(${modCount})` : ''}</button>}
              {it && <button class="ghost tiny" onClick={() => { const m = { ...ids }; delete m[slot]; setIds(m); }}>外す</button>}
            </div>
          );
        })}
      </div>
      <p class="muted">MODを設定していない防具は、装備時にMODを変えません。</p>
      <input value={note} onInput={(e) => setNote(e.currentTarget.value)} placeholder="メモ" />
      <div class="row">
        <button class="primary" disabled={!name} onClick={save}>保存</button>
        <button class="ghost" onClick={onClose}>キャンセル</button>
      </div>

      {picking !== null && (
        <Modal title={`${SLOT_NAMES[picking]}を選ぶ`} onClose={() => setPicking(null)}>
          <input value={query} onInput={(e) => setQuery(e.currentTarget.value)} placeholder="名前で絞り込み" />
          <div class="list">
            {candidates(picking).slice(0, 80).map((it) => (
              <ItemTile item={it} onClick={() => { setIds({ ...ids, [picking]: it.id }); setPicking(null); }}
                extra={<div class="tile-sub">{ownerLabel(it, profile.characters)}{it.stats ? ` · 合計 ${it.stats.reduce((a, b) => a + b, 0)}` : ''}</div>} />
            ))}
          </div>
        </Modal>
      )}
      {subOpen && (
        <SubclassEditor profile={profile} manifest={manifest} characterId={characterId} value={sub}
          onChange={setSub} onClose={() => setSubOpen(false)} />
      )}
      {modItem && (
        <ModEditor item={modItem} manifest={manifest} value={mods[modItem.id] ?? modsOf(modItem)}
          onChange={(v) => setMods({ ...mods, [modItem.id]: v })} onClose={() => setModItem(null)} />
      )}
    </Modal>
  );
}
