import { useState } from 'preact/hooks';
import { BUCKETS, SUBCLASS_GROUPS, subclassGroup } from '../../config';
import type { Item, Manifest, Profile } from '../../types';
import { Icon, Modal } from '../../ui';

export type SubclassPlan = { hash: number; plugs: Record<number, number> };

export const subclassOf = (it: Item): SubclassPlan => ({
  hash: it.hash, plugs: Object.fromEntries((it.sockets ?? []).map((s) => [s.index, s.plug])),
});

/** サブクラス構成のアイコン列(一覧・編集で共用) */
export function SubclassSummary({ plan, manifest, size = 28 }: { plan: SubclassPlan; manifest: Manifest; size?: number }) {
  const plugs = Object.values(plan.plugs).sort((a, b) => subclassGroup(manifest.items[a]?.pc) - subclassGroup(manifest.items[b]?.pc));
  return (
    <div class="loadout-row">
      <Icon def={manifest.items[plan.hash]} size={size + 8} />
      {plugs.map((h) => <Icon def={manifest.items[h]} size={size} />)}
    </div>
  );
}

export function SubclassEditor({ profile, manifest, characterId, value, onChange, onClose }: {
  profile: Profile; manifest: Manifest; characterId: string;
  value?: SubclassPlan; onChange: (v: SubclassPlan | undefined) => void; onClose: () => void;
}) {
  const subclasses = profile.items.filter((i) => i.slot === BUCKETS.subclass && i.owner === characterId);
  const item = value ? subclasses.find((s) => s.hash === value.hash) : undefined;
  const [picking, setPicking] = useState<number | null>(null);

  const groups = SUBCLASS_GROUPS.map(([, label], gi) => ({
    label, sockets: (item?.sockets ?? []).filter((s) => subclassGroup(manifest.items[s.plug]?.pc) === gi),
  })).filter((g) => g.sockets.length);
  const pickingSocket = item?.sockets?.find((s) => s.index === picking);
  // 同じ種別の他ソケットで使っているもの(アスペクト/フラグメントの重複防止)
  const usedElsewhere = (idx: number) => new Set(Object.entries(value?.plugs ?? {}).filter(([k]) => Number(k) !== idx).map(([, v]) => v));

  return (
    <Modal title="サブクラス" onClose={onClose}>
      <div class="exotic-grid">
        {subclasses.map((s) => (
          <button class={value?.hash === s.hash ? 'exotic-cell on' : 'exotic-cell'} onClick={() => onChange(value?.hash === s.hash ? value : subclassOf(s))}>
            <Icon def={s.def} size={44} /><small>{s.def.n}</small>
          </button>
        ))}
      </div>
      {subclasses.length === 0 && <p class="muted">このキャラのサブクラスが読み込めていません。</p>}
      {value && <div class="row"><button class="ghost" onClick={() => onChange(undefined)}>サブクラスを保存しない</button></div>}

      {item && value && groups.map((g) => (
        <div>
          <h2>{g.label}</h2>
          <div class="row">
            {g.sockets.map((s) => {
              const h = value.plugs[s.index] ?? s.plug;
              return (
                <button class="sub-socket" onClick={() => setPicking(s.index)} title={manifest.items[h]?.d}>
                  <Icon def={manifest.items[h]} size={40} /><small>{manifest.items[h]?.n}</small>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {pickingSocket && value && (
        <Modal title="選択" onClose={() => setPicking(null)}>
          <div class="list">
            {(pickingSocket.options?.length ? pickingSocket.options : [pickingSocket.plug])
              .filter((h) => !usedElsewhere(pickingSocket.index).has(h) || manifest.items[h]?.n.includes('空'))
              .map((h) => (
                <button class="option-row" onClick={() => { onChange({ ...value, plugs: { ...value.plugs, [pickingSocket.index]: h } }); setPicking(null); }}>
                  <Icon def={manifest.items[h]} size={36} />
                  <span><strong>{manifest.items[h]?.n}</strong><br /><small class="muted">{manifest.items[h]?.d}</small></span>
                </button>
              ))}
          </div>
        </Modal>
      )}
    </Modal>
  );
}
