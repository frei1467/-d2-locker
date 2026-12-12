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
