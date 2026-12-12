import { useMemo, useState } from 'preact/hooks';
import { ARMOR_BUCKETS, SLOT_NAMES, TIER_EXOTIC } from '../../config';
import type { ExoticMode } from '../../optimizer/core';
import type { Item, Manifest } from '../../types';
import { Icon, Modal } from '../../ui';

/** エキゾチック防具を選ぶボタンと選択画面 */
export function ExoticPicker({ armor, manifest, value, onChange }: {
  armor: Item[]; manifest: Manifest; value: ExoticMode; onChange: (v: ExoticMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const exotics = useMemo(() => {
    const m = new Map<number, Item>();
    for (const a of armor) if (a.def.t === TIER_EXOTIC && !m.has(a.hash)) m.set(a.hash, a);
    return [...m.values()].sort((a, b) => ARMOR_BUCKETS.indexOf(a.slot) - ARMOR_BUCKETS.indexOf(b.slot) || a.def.n.localeCompare(b.def.n, 'ja'));
  }, [armor]);
  const label = value.kind === 'any' ? 'どれでも' : value.kind === 'none' ? 'エキゾなし' : manifest.items[value.hash]?.n;
  const def = value.kind === 'item' ? manifest.items[value.hash] : undefined;
  const pick = (v: ExoticMode) => { onChange(v); setOpen(false); };

  return (
    <>
      <button class="exotic-pick" onClick={() => setOpen(true)}>{def && <Icon def={def} size={28} />} {label} ▾</button>
      {open && (
        <Modal title="エキゾチックを選ぶ" onClose={() => setOpen(false)}>
          <div class="row">
            <button class={value.kind === 'any' ? 'on' : ''} onClick={() => pick({ kind: 'any' })}>どれでも</button>
            <button class={value.kind === 'none' ? 'on' : ''} onClick={() => pick({ kind: 'none' })}>エキゾなし</button>
          </div>
          {ARMOR_BUCKETS.map((slot) => {
            const list = exotics.filter((x) => x.slot === slot);
            if (!list.length) return null;
            return (
              <>
                <h2>{SLOT_NAMES[slot]}</h2>
                <div class="exotic-grid">
                  {list.map((x) => (
                    <button class={value.kind === 'item' && value.hash === x.hash ? 'exotic-cell on' : 'exotic-cell'} onClick={() => pick({ kind: 'item', hash: x.hash })}>
                      <Icon def={x.def} size={48} /><small>{x.def.n}</small>
                    </button>
                  ))}
                </div>
              </>
            );
          })}
        </Modal>
      )}
    </>
  );
}
