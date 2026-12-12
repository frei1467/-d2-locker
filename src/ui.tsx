import { ICON_ROOT, TIER_EXOTIC } from './config';
import type { DefItem, Item } from './types';

export function Icon({ def, size = 40, title }: { def?: DefItem; size?: number; title?: string }) {
  if (!def?.i) return <span class="icon blank" style={{ width: size, height: size }} />;
  return <img class="icon" loading="lazy" width={size} height={size} src={ICON_ROOT + def.i} alt="" title={title ?? def.n} />;
}

export function ItemTile({ item, onClick, extra }: { item: Item; onClick?: () => void; extra?: preact.ComponentChildren }) {
  const cls = ['tile', item.def.t === TIER_EXOTIC ? 'exotic' : '', item.equipped ? 'equipped' : ''].join(' ');
  return (
    <div class={cls} onClick={onClick}>
      <Icon def={item.def} />
      <div class="tile-body">
        <div class="tile-name">{item.locked ? '🔒 ' : ''}{item.def.n}</div>
        <div class="tile-sub">{item.def.tn}{item.power ? ` · ${item.power}` : ''}{item.gearTier ? ` · T${item.gearTier}` : ''}</div>
        {extra}
      </div>
    </div>
  );
}

export function ownerLabel(item: Item, chars: { id: string; classType: number }[]) {
  if (item.owner === 'vault') return '保管庫';
  const c = chars.find((c) => c.id === item.owner);
  return c ? ['タイタン', 'ハンター', 'ウォーロック'][c.classType] : '?';
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: preact.ComponentChildren }) {
  return (
    <div class="modal-bg" onClick={onClose}>
      <div class="modal" onClick={(e) => e.stopPropagation()}>
        <div class="row between modal-head"><strong>{title}</strong><button class="ghost" onClick={onClose}>✕</button></div>
        <div class="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function StatLine({ stats, mods }: { stats: number[]; mods?: number[] }) {
  const names = ['武器', '体力', 'クラス', 'グレネード', 'スーパー', '近接'];
  return (
    <div class="stats">
      {names.map((n, i) => (
        <span class="stat"><small>{n}</small> {stats[i]}{mods?.[i] ? <em> (+{mods[i] * 10})</em> : null}</span>
      ))}
      <span class="stat"><small>合計</small> {stats.reduce((a, b) => a + b, 0)}</span>
    </div>
  );
}
