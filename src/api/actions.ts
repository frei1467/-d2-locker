import type { Item, Profile } from '../types';
import { bungie } from './bungie';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function setLock(p: Profile, item: Item, locked: boolean) {
  const characterId = item.owner === 'vault' ? p.characters[0].id : item.owner;
  await bungie('/Destiny2/Actions/Items/SetLockState/', {
    state: locked, itemId: item.id, characterId, membershipType: p.membershipType,
  });
  item.locked = locked;
}

async function transfer(p: Profile, item: Item, toVault: boolean, characterId: string) {
  await bungie('/Destiny2/Actions/Items/TransferItem/', {
    itemReferenceHash: item.hash, stackSize: 1, transferToVault: toVault,
    itemId: item.id, characterId, membershipType: p.membershipType,
  });
  item.owner = toVault ? 'vault' : characterId;
  await wait(150);
}

/** 指定キャラにアイテムを移して装備する。進捗はonStepで通知。 */
export async function equipItems(p: Profile, characterId: string, items: Item[], onStep?: (msg: string) => void) {
  for (const it of items) {
    if (it.owner === characterId) continue;
    if (it.equipped) throw new Error(`${it.def.n} は別キャラが装備中のため移動できません`);
    if (it.owner !== 'vault') {
      onStep?.(`${it.def.n} を保管庫へ`);
      await transfer(p, it, true, it.owner);
    }
    onStep?.(`${it.def.n} をキャラへ`);
    await transfer(p, it, false, characterId);
  }
  onStep?.('装備中…');
  const r = await bungie<any>('/Destiny2/Actions/Items/EquipItems/', {
    itemIds: items.map((i) => i.id), characterId, membershipType: p.membershipType,
  });
  const failed = (r?.equipResults ?? []).filter((e: any) => e.equipStatus !== 1);
  for (const it of items) {
    if (!failed.some((f: any) => f.itemInstanceId === it.id)) {
      for (const other of p.items) if (other.owner === characterId && other.slot === it.slot) other.equipped = false;
      it.equipped = true;
    }
  }
  if (failed.length) throw new Error(`${failed.length}個のアイテムを装備できませんでした(エキゾ重複など)`);
}

/** アイテムを保管庫または指定キャラへ移動する。装備中なら同じ枠の別アイテムに付け替えてから移す。 */
export async function moveItem(p: Profile, item: Item, to: 'vault' | string, onStep?: (msg: string) => void) {
  if (item.owner === to) return;
  if (item.equipped) {
    const repl = p.items
      .filter((i) => i.owner === item.owner && i.slot === item.slot && !i.equipped && i.id !== item.id)
      .sort((a, b) => (a.def.t === 6 ? 1 : 0) - (b.def.t === 6 ? 1 : 0))[0];
    if (!repl) throw new Error(`${item.def.n} は装備中で、代わりに装備できるアイテムがキャラにありません`);
    onStep?.(`${repl.def.n} に付け替え中…`);
    await bungie('/Destiny2/Actions/Items/EquipItem/', { itemId: repl.id, characterId: item.owner, membershipType: p.membershipType });
    repl.equipped = true;
    item.equipped = false;
  }
  if (item.owner !== 'vault') {
    onStep?.(`${item.def.n} を保管庫へ`);
    await transfer(p, item, true, item.owner);
  }
  if (to !== 'vault') {
    onStep?.(`${item.def.n} をキャラへ`);
    await transfer(p, item, false, to);
  }
}
