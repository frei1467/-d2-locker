import { useMemo, useState } from 'preact/hooks';
import { CLASS_NAMES, SLOT_NAMES, STATS } from '../config';
import { setLock } from '../api/actions';
import { loadouts, tags as tagStore, type Tag } from '../store';
import type { Item, Manifest, Profile } from '../types';
import { ItemTile, ownerLabel } from '../ui';

interface Candidate { item: Item; reason: string; better: Item }

const perkNameSet = (w: Item, m: Manifest) => new Set(w.perkColumns!.flat().map((h) => m.items[h]?.n).filter(Boolean));
const rank = (i: Item) => (i.locked ? 1e6 : 0) + (i.equipped ? 1e5 : 0) + i.gearTier * 1e4 + i.power;

function findCandidates(p: Profile, m: Manifest): { weapons: Candidate[]; armor: Candidate[] } {
  const weapons: Candidate[] = [];
  const byHash = new Map<number, Item[]>();
  for (const w of p.items) if (w.perkColumns) byHash.set(w.hash, [...(byHash.get(w.hash) ?? []), w]);
  for (const group of byHash.values()) {
    if (group.length < 2) continue;
    const sets = new Map(group.map((w) => [w.id, perkNameSet(w, m)]));
    for (const a of group) {
      const A = sets.get(a.id)!;
      const better = group.find((b) => {
        if (b === a) return false;
        const B = sets.get(b.id)!;
        for (const n of A) if (!B.has(n)) return false;
        // 完全に同じパーク構成なら、ランクの低い方を候補にする
        return B.size > A.size || rank(b) > rank(a) || (rank(b) === rank(a) && b.id > a.id);
      });
      if (better) weapons.push({ item: a, better, reason: `同じ武器「${better.def.n}」(${ownerLabel(better, p.characters)})がこのパークをすべて持っています` });
    }
  }

  const armor: Candidate[] = [];
  const list = p.items.filter((i) => i.stats);
  for (const a of list) {
    const better = list.find((b) => {
      if (b === a || b.slot !== a.slot || b.def.c !== a.def.c) return false;
      if ((b.def.set ?? 0) !== (a.def.set ?? 0)) return false;
      if (a.def.t === 6 || b.def.t === 6) { if (a.hash !== b.hash) return false; }
      let strictly = false;
      for (let i = 0; i < STATS.length; i++) {
        if (b.stats![i] < a.stats![i]) return false;
        if (b.stats![i] > a.stats![i]) strictly = true;
      }
      if (b.gearTier < a.gearTier) return false;
      return strictly || b.gearTier > a.gearTier || rank(b) > rank(a) || (rank(b) === rank(a) && b.id > a.id);
    });
    if (better) armor.push({ item: a, better, reason: `「${better.def.n}」(${ownerLabel(better, p.characters)})の方が全ステータスで同等以上です` });
  }
  return { weapons, armor };
}

export function VaultCleanup({ profile, manifest }: { profile: Profile; manifest: Manifest }) {
  const [kind, setKind] = useState<'weapons' | 'armor'>('weapons');
  const [vaultOnly, setVaultOnly] = useState(true);
  const [hideLocked, setHideLocked] = useState(true);
  const [tagMap, setTagMap] = useState<Record<string, Tag>>(tagStore.all());
  const [busy, setBusy] = useState('');
  const [, force] = useState(0);

  const cands = useMemo(() => findCandidates(profile, manifest), [profile, manifest]);
  const used = useMemo(() => new Set(loadouts.all().flatMap((l) => l.itemIds)), []);
  const vaultCount = profile.items.filter((i) => i.owner === 'vault').length;

  const list = cands[kind].filter((c) =>
    (!vaultOnly || c.item.owner === 'vault') && (!hideLocked || !c.item.locked) && !used.has(c.item.id) && tagMap[c.item.id] !== 'keep');

  const tag = (id: string, t: Tag | null) => { tagStore.set(id, t); setTagMap(tagStore.all()); };
  const toggleLock = async (it: Item) => {
    setBusy(it.id);
    try { await setLock(profile, it, !it.locked); force((x) => x + 1); } catch (e: any) { alert(e.message); }
    setBusy('');
  };

  return (
    <section>
      <div class="panel">
        <p>保管庫: <strong>{vaultCount}</strong> 個 / 分解候補: 武器 {cands.weapons.length} · 防具 {cands.armor.length}</p>
        <div class="row">
          <button class={kind === 'weapons' ? 'on' : ''} onClick={() => setKind('weapons')}>武器(重複)</button>
          <button class={kind === 'armor' ? 'on' : ''} onClick={() => setKind('armor')}>防具(下位互換)</button>
        </div>
        <div class="row">
          <label class="check"><input type="checkbox" checked={vaultOnly} onChange={(e) => setVaultOnly(e.currentTarget.checked)} /> 保管庫のみ</label>
          <label class="check"><input type="checkbox" checked={hideLocked} onChange={(e) => setHideLocked(e.currentTarget.checked)} /> ロック中を隠す</label>
        </div>
        <p class="muted">保存済みロードアウトで使っているもの、「残す」にしたものは表示しません。分解はゲーム内で行ってください。</p>
      </div>
      <p class="muted">{list.length}件</p>
      <div class="list">
        {list.map((c) => (
          <div class={tagMap[c.item.id] === 'junk' ? 'card junk' : 'card'}>
            <ItemTile item={c.item} extra={<div class="tile-sub">{ownerLabel(c.item, profile.characters)} · {SLOT_NAMES[c.item.slot]}{c.item.stats ? ` · ${CLASS_NAMES[c.item.def.c!] ?? '共通'}` : ''}</div>} />
            {c.item.stats && (
              <div class="stats">{STATS.map((s, i) => {
                const d = c.better.stats![i] - c.item.stats![i];
                return <span class="stat"><small>{s.name}</small> {c.item.stats![i]}{d > 0 && <em class="down"> ({d}↓)</em>}</span>;
              })}</div>
            )}
            <small class="muted">{c.reason}</small>
            <div class="row">
              <button onClick={() => tag(c.item.id, tagMap[c.item.id] === 'junk' ? null : 'junk')}>{tagMap[c.item.id] === 'junk' ? '分解マーク解除' : '分解マーク'}</button>
              <button onClick={() => tag(c.item.id, 'keep')}>残す</button>
              <button class="ghost" disabled={busy === c.item.id} onClick={() => toggleLock(c.item)}>{c.item.locked ? 'ロック解除' : 'ロック'}</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
