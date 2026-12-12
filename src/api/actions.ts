import { subclassGroup } from '../config';
import type { Item, Manifest, Profile } from '../types';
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

async function insertPlug(p: Profile, item: Item, characterId: string, socketIndex: number, plugItemHash: number) {
  await bungie('/Destiny2/Actions/Items/InsertSocketPlugFree/', {
    plug: { socketIndex, socketArrayType: 0, plugItemHash },
    itemId: item.id, characterId, membershipType: p.membershipType,
  });
  const s = item.sockets?.find((x) => x.index === socketIndex);
  if (s) s.plug = plugItemHash;
  await wait(250);
}

/** サブクラスを装備して構成を適用する。失敗したソケット数を返す */
export async function applySubclass(p: Profile, m: Manifest, characterId: string, sub: { hash: number; plugs: [number, number][] }, onStep?: (msg: string) => void) {
  const item = p.items.find((i) => i.owner === characterId && i.hash === sub.hash);
  if (!item) throw new Error('このキャラにそのサブクラスがありません');
  if (!item.equipped) {
    onStep?.(`${item.def.n} を装備中…`);
    await bungie('/Destiny2/Actions/Items/EquipItem/', { itemId: item.id, characterId, membershipType: p.membershipType });
    for (const o of p.items) if (o.owner === characterId && o.slot === item.slot) o.equipped = false;
    item.equipped = true;
  }
  // アスペクトを先に入れないとフラグメント枠が足りないので、種別順に入れる
  const plugs = [...sub.plugs].sort((a, b) => subclassGroup(m.items[a[1]]?.pc) - subclassGroup(m.items[b[1]]?.pc));
  let failed = 0;
  for (const [idx, plug] of plugs) {
    const cur = item.sockets?.find((s) => s.index === idx);
    if (cur?.plug === plug) continue;
    onStep?.(`${m.items[plug]?.n ?? 'サブクラス'} を設定中…`);
    try { await insertPlug(p, item, characterId, idx, plug); } catch { failed++; }
  }
  return failed;
}

/** 防具MODを付け替える。失敗したソケット数を返す */
export async function applyArmorMods(p: Profile, m: Manifest, characterId: string, plan: Record<string, [number, number][]>, onStep?: (msg: string) => void) {
  let failed = 0;
  const jobs: { item: Item; idx: number; plug: number; empty?: number }[] = [];
  for (const [id, sockets] of Object.entries(plan)) {
    const item = p.items.find((i) => i.id === id);
    if (!item || item.owner !== characterId) { failed += sockets.length; continue; }
    for (const [idx, plug] of sockets) {
      const cur = item.sockets?.find((s) => s.index === idx);
      if (cur && cur.plug !== plug) jobs.push({ item, idx, plug, empty: cur.empty });
    }
  }
  // エネルギー不足を避けるため、先に外してから付ける
  for (const j of jobs) {
    if (j.empty && j.plug !== j.empty) {
      onStep?.(`${j.item.def.n} のMODを外し中…`);
      try { await insertPlug(p, j.item, characterId, j.idx, j.empty); } catch { /* 後で付けるときに再挑戦 */ }
    }
  }
  for (const j of jobs) {
    const cur = j.item.sockets?.find((s) => s.index === j.idx);
    if (cur?.plug === j.plug) continue;
    onStep?.(`${m.items[j.plug]?.n ?? 'MOD'} を装着中…`);
    try { await insertPlug(p, j.item, characterId, j.idx, j.plug); } catch { failed++; }
  }
  return failed;
}
