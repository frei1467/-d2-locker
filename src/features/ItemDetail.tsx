import { CLASS_NAMES } from '../config';
import type { Item, Manifest, Profile } from '../types';
import { DmgBreaker, Icon, Modal, StatLine, ownerLabel } from '../ui';
import { armorKey, statName } from './VaultCleanup';

const COL_NAMES: Record<string, string> = {
  barrels: '銃身', tubes: '銃身', bowstrings: '弦', blades: '刃', hafts: '柄', scopes: 'スコープ',
  magazines: 'マガジン', magazines_gl: 'マガジン', arrows: '矢', batteries: 'バッテリー', guards: 'ガード',
  grips: 'グリップ', stocks: 'ストック', frames: '特性', origins: '起源特性',
};

/** 武器の左右の特性列(特性が2列あればその2列) */
export const traitCols = (w: Item, m: Manifest) => (w.perkColumns ?? []).filter((c) => m.items[c[0]]?.pc === 'frames');

function Perk({ h, m, on, desc }: { h: number; m: Manifest; on?: boolean; desc?: boolean }) {
  const d = m.items[h];
  return (
    <div class={'detail-perk' + (on ? ' on' : '')}>
      <Icon def={d} size={28} />
      <div><strong>{d?.n ?? '?'}</strong>{desc && d?.d ? <p class="muted">{d.d}</p> : null}</div>
    </div>
  );
}

export function ItemDetail({ item, manifest: m, profile, onClose }: { item: Item; manifest: Manifest; profile: Profile; onClose: () => void }) {
  const cur = new Set(item.plugs ?? item.perkColumns?.map((c) => c[0]) ?? []);
  const isWeapon = !!item.perkColumns;
  return (
    <Modal title={item.def.n} onClose={onClose}>
      <div class="detail-head">
        <Icon def={item.def} size={56} />
        <div>
          <div>{item.def.tn}{item.power ? ` · ${item.power}` : ''}{item.gearTier ? ` · T${item.gearTier}` : ''}{item.masterwork ? ' · マスターワーク済み' : ''}</div>
          <div class="muted">{ownerLabel(item, profile.characters)}{item.equipped ? '(装備中)' : ''}{item.locked ? ' · 🔒ロック中' : ''}</div>
          {isWeapon && <div class="row"><DmgBreaker m={m} dmg={item.damageType} breaker={item.breaker} /></div>}
        </div>
      </div>
      {isWeapon ? (
        <>
          {item.frame && <><h3>アーキタイプ</h3><Perk h={item.frame} m={m} on desc /></>}
          {item.perkColumns!.map((col, i) => (
            <div class="detail-col">
              <h3>{COL_NAMES[m.items[col[0]]?.pc ?? ''] ?? `列${i + 1}`}{col.length > 1 ? <small class="muted"> ({col.length}種)</small> : null}</h3>
              {col.map((h) => <Perk h={h} m={m} on={cur.has(h)} desc={cur.has(h) || m.items[h]?.pc === 'frames'} />)}
            </div>
          ))}
        </>
      ) : (
        <>
          {(() => {
            const k = armorKey(item, m);
            return (
              <div class="armor-key">
                <span class="tag-arch">{k.arch || '—'}<small class="arch-stats">({statName(k.primary)}・{statName(k.secondary)})</small></span>
                <span>第3: <strong>{statName(k.third)}</strong></span>
                <span>チューニング: <strong>{statName(k.tuning)}</strong></span>
              </div>
            );
          })()}
          {item.def.c !== undefined && item.def.c < 3 && <p class="muted">クラス: {CLASS_NAMES[item.def.c]}</p>}
          {item.def.set ? <p>セット: <strong>{m.sets[item.def.set]?.n ?? '—'}</strong></p> : null}
          <h3>ステータス(MOD除く)</h3>
          {item.stats && <StatLine stats={item.stats} />}
          {item.archetype && <><h3>アーキタイプ</h3><Perk h={item.archetype} m={m} on desc /></>}
          {item.exoticPerks?.length ? <><h3>パーク</h3>{item.exoticPerks.map((h) => <Perk h={h} m={m} on desc />)}</> : null}
          {item.sockets?.some((s) => s.plug && s.plug !== s.empty) && (
            <>
              <h3>装着中のMOD</h3>
              {item.sockets.filter((s) => s.plug && s.plug !== s.empty).map((s) => <Perk h={s.plug} m={m} on desc />)}
            </>
          )}
        </>
      )}
    </Modal>
  );
}
