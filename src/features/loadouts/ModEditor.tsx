import { useState } from 'preact/hooks';
import { modsForSocket } from '../../mods';
import type { Item, Manifest } from '../../types';
import { Icon, Modal } from '../../ui';

export const modsOf = (it: Item): Record<number, number> => Object.fromEntries((it.sockets ?? []).map((s) => [s.index, s.plug]));

export function ModEditor({ item, manifest, value, onChange, onClose }: {
  item: Item; manifest: Manifest; value: Record<number, number>; onChange: (v: Record<number, number>) => void; onClose: () => void;
}) {
  const [picking, setPicking] = useState<number | null>(null);
  const sockets = item.sockets ?? [];
  const energy = sockets.reduce((a, s) => a + (manifest.items[value[s.index] ?? s.plug]?.ec ?? 0), 0);
  const socket = sockets.find((s) => s.index === picking);

  return (
    <Modal title={`${item.def.n} のMOD`} onClose={onClose}>
      <p class="muted">使用エネルギー合計: {energy}</p>
      {sockets.length === 0 && <p class="muted">MODソケットが見つかりません。</p>}
      <div class="row">
        {sockets.map((s) => {
          const h = value[s.index] ?? s.plug;
          return (
            <button class="sub-socket" onClick={() => setPicking(s.index)} title={manifest.items[h]?.d}>
              <Icon def={manifest.items[h]} size={40} /><small>{manifest.items[h]?.n}</small>
              {manifest.items[h]?.ec ? <small class="muted">⚡{manifest.items[h].ec}</small> : null}
            </button>
          );
        })}
      </div>
      {socket && (
        <Modal title="MODを選ぶ" onClose={() => setPicking(null)}>
          <div class="list">
            {[socket.empty, ...modsForSocket(manifest, socket.empty)].filter((h): h is number => !!h).map((h) => (
              <button class="option-row" onClick={() => { onChange({ ...value, [socket.index]: h }); setPicking(null); }}>
                <Icon def={manifest.items[h]} size={36} />
                <span><strong>{manifest.items[h]?.n}</strong>{manifest.items[h]?.ec ? ` ⚡${manifest.items[h].ec}` : ''}<br /><small class="muted">{manifest.items[h]?.d}</small></span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </Modal>
  );
}
