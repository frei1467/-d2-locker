import { useState } from 'preact/hooks';
import { ARMOR_BUCKETS, CLASS_NAMES, SLOT_NAMES, WEAPON_BUCKETS } from '../../config';
import type { Item, Profile, SavedLoadout } from '../../types';
import { Icon, ItemTile, Modal, ownerLabel } from '../../ui';
import { norm } from '../../wish';

export const LOADOUT_SLOTS = [...WEAPON_BUCKETS, ...ARMOR_BUCKETS];

export function LoadoutEditor({ profile, initial, onSave, onClose }: {
  profile: Profile; initial: SavedLoadout; onSave: (l: SavedLoadout) => void; onClose: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [note, setNote] = useState(initial.note ?? '');
  const [ids, setIds] = useState<Record<number, string>>(() => {
    const m: Record<number, string> = {};
    for (const id of initial.itemIds) { const it = profile.items.find((i) => i.id === id); if (it) m[it.slot] = id; }
    return m;
  });
  const [picking, setPicking] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const byId = (id?: string) => (id ? profile.items.find((i) => i.id === id) : undefined);

  const candidates = (slot: number): Item[] => profile.items
    .filter((i) => i.slot === slot && (!i.stats || i.def.c === initial.classType || i.def.c === 3))
    .filter((i) => !query || norm(i.def.n + (i.def.tn ?? '')).includes(norm(query)))
    .sort((a, b) => (b.def.t ?? 0) - (a.def.t ?? 0) || a.def.n.localeCompare(b.def.n, 'ja'));

  return (
    <Modal title={`ロードアウト編集(${CLASS_NAMES[initial.classType]})`} onClose={onClose}>
      <input value={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="名前" />
      <div class="slot-grid">
        {LOADOUT_SLOTS.map((slot) => {
          const it = byId(ids[slot]);
          return (
            <div class="slot-cell">
              <button class="slot-btn" onClick={() => { setQuery(''); setPicking(slot); }} title={SLOT_NAMES[slot]}>
                {it ? <Icon def={it.def} size={44} /> : <span class="slot-empty">+</span>}
              </button>
              <small>{it ? it.def.n : SLOT_NAMES[slot]}</small>
              {it && <button class="ghost tiny" onClick={() => { const m = { ...ids }; delete m[slot]; setIds(m); }}>外す</button>}
            </div>
          );
        })}
      </div>
      <input value={note} onInput={(e) => setNote(e.currentTarget.value)} placeholder="メモ" />
      <div class="row">
        <button class="primary" disabled={!name} onClick={() => onSave({ ...initial, name, note, itemIds: Object.values(ids) })}>保存</button>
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
    </Modal>
  );
}
