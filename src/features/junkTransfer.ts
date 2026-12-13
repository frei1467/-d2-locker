import { moveItem, setLock } from '../api/actions';
import { ARMOR_BUCKETS, WEAPON_BUCKETS } from '../config';
import type { Item, Profile } from '../types';

/** キャラの1枠に置ける未装備アイテム数 */
const SLOT_CAP = 9;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const GEAR = [...WEAPON_BUCKETS, ...ARMOR_BUCKETS];

export interface JunkPlan {
  /** キャラから保管庫へ戻す(分解マーク以外・未装備) */
  toVault: Item[];
  /** 分解マーク品の移動先 */
  toChar: { item: Item; to: string }[];
  /** 置き場所がなく移動できない分解マーク品 */
  noRoom: Item[];
  /** ロック解除する分解マーク品(移動後キャラにあるもの) */
  unlock: Item[];
}

/** 最後に遊んだキャラ以外を優先する並び */
export function charOrder(p: Profile) {
  return [...p.characters].sort((a, b) => (a.lastPlayed ?? 0) - (b.lastPlayed ?? 0));
}

export function planJunk(p: Profile, isJunk: (i: Item) => boolean): JunkPlan {
  const gear = p.items.filter((i) => GEAR.includes(i.slot));
  const toVault = gear.filter((i) => i.owner !== 'vault' && !i.equipped && !isJunk(i));
  const junk = gear.filter((i) => isJunk(i) && !i.equipped);
  // 保管庫へ戻した後の各キャラ・各枠の空き
  const used = new Map<string, number>();
  const key = (c: string, s: number) => `${c}:${s}`;
  for (const i of gear) if (i.owner !== 'vault' && !i.equipped && isJunk(i)) used.set(key(i.owner, i.slot), (used.get(key(i.owner, i.slot)) ?? 0) + 1);
  const order = charOrder(p);
  const toChar: JunkPlan['toChar'] = [];
  const noRoom: Item[] = [];
  for (const it of junk.filter((i) => i.owner === 'vault')) {
    const cl = it.def.c;
    const armor = ARMOR_BUCKETS.includes(it.slot) && cl !== undefined && cl !== 3;
    // 防具は装備できない別クラスのキャラ1→キャラ2の順に入れ、どちらも埋まったら同じクラスのキャラへ
    const prefs = armor ? [...p.characters.filter((c) => c.classType !== cl), ...p.characters.filter((c) => c.classType === cl)] : order;
    const c = prefs.find((c) => (used.get(key(c.id, it.slot)) ?? 0) < SLOT_CAP);
    if (!c) { noRoom.push(it); continue; }
    used.set(key(c.id, it.slot), (used.get(key(c.id, it.slot)) ?? 0) + 1);
    toChar.push({ item: it, to: c.id });
  }
  const unlock = [...junk.filter((i) => i.owner !== 'vault'), ...toChar.map((t) => t.item)].filter((i) => i.locked);
  return { toVault, toChar, noRoom, unlock };
}

/** 計画を実行する。保管庫が満杯の場合に備え、先に入れられる分だけ分解品をキャラへ移す */
export async function runJunk(p: Profile, plan: JunkPlan, isJunk: (i: Item) => boolean, onStep: (msg: string) => void) {
  const errors: string[] = [];
  const free = (c: string, s: number) => SLOT_CAP - p.items.filter((i) => i.owner === c && i.slot === s && !i.equipped).length;
  const pending = [...plan.toChar];
  let done = 0;
  const total = plan.toVault.length + plan.toChar.length + plan.unlock.length;
  const step = (m: string) => onStep(`(${done}/${total}) ${m}`);
  let unlocked = 0;
  // ロック解除。連続で叩くとBungie側で制限されるので、間隔を空けて最大4回まで再試行する
  const unlock = async (it: Item) => {
    if (!it.locked) return;
    step(`${it.def.n} のロック解除`);
    let err = '';
    for (let attempt = 0; attempt < 4; attempt++) {
      try { await setLock(p, it, false); err = ''; break; }
      catch (e: any) { err = e.message; await wait(1000 * 2 ** attempt); }
    }
    if (err) errors.push(`${it.def.n}: ロック解除失敗 (${err})`); else unlocked++;
    await wait(400);
  };
  const pushJunk = async () => {
    for (const t of [...pending]) {
      if (free(t.to, t.item.slot) <= 0) continue;
      await unlock(t.item);  // 移動する前に1個ずつロック解除
      try { await moveItem(p, t.item, t.to, step); } catch (e: any) { errors.push(`${t.item.def.n}: ${e.message}`); }
      pending.splice(pending.indexOf(t), 1);
      done++;
    }
  };
  await pushJunk();
  for (const it of plan.toVault) {
    try { await moveItem(p, it, 'vault', step); } catch (e: any) { errors.push(`${it.def.n}: ${e.message}`); }
    done++;
  }
  await pushJunk();
  for (const t of pending) errors.push(`${t.item.def.n}: キャラの枠に空きがありません`);
  // 元からキャラにあった分解マーク品など、残っているロックも解除する
  for (const it of p.items.filter((i) => GEAR.includes(i.slot) && i.owner !== 'vault' && i.locked && isJunk(i))) await unlock(it);
  done = total;
  return { errors, unlocked };
}
