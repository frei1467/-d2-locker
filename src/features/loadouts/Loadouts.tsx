import { useState } from 'preact/hooks';
import { BUCKETS, CLASS_NAMES, WEAPON_BUCKETS } from '../../config';
import { applyArmorMods, applySubclass, equipItems } from '../../api/actions';
import { planStatMods } from '../../mods';
import { loadouts } from '../../store';
import type { OptResult } from '../../optimizer/core';
import type { Item, Manifest, Profile, SavedLoadout } from '../../types';
import { Icon, StatLine } from '../../ui';
import { LOADOUT_SLOTS, LoadoutEditor } from './LoadoutEditor';
import { Optimizer } from './Optimizer';
import { QuickBuild } from './QuickBuild';
import { Builds } from './Builds';
import { SubclassSummary } from './SubclassEditor';

interface Props { profile: Profile; manifest: Manifest; onChanged: () => void }

const armorTotal = (items: Item[]) => {
  const t = [0, 0, 0, 0, 0, 0];
  for (const it of items) if (it.stats) it.stats.forEach((v, i) => (t[i] += v));
  return t;
};

export function Loadouts({ profile, manifest, onChanged }: Props) {
  const [charId, setCharId] = useState(profile.characters[0]?.id ?? '');
  const char = profile.characters.find((c) => c.id === charId);
  const classType = char?.classType ?? 0;
  const [view, setView] = useState<'list' | 'builds' | 'quick' | 'optimizer'>('list');
  const [saved, setSaved] = useState<SavedLoadout[]>(loadouts.all());
  const [editing, setEditing] = useState<SavedLoadout | null>(null);
  const [status, setStatus] = useState('');

  const persist = (list: SavedLoadout[]) => { loadouts.save(list); setSaved(list); };
  const upsert = (l: SavedLoadout) => persist(saved.some((x) => x.id === l.id) ? saved.map((x) => (x.id === l.id ? l : x)) : [...saved, l]);
  const blank = (itemIds: string[] = [], extra: Partial<SavedLoadout> = {}): SavedLoadout =>
    ({ id: crypto.randomUUID(), name: '', classType, itemIds, createdAt: new Date().toISOString(), ...extra });
  const itemsOf = (l: SavedLoadout) => l.itemIds.map((id) => profile.items.find((i) => i.id === id)).filter(Boolean) as Item[];

  const equip = async (ids: string[], l?: Pick<SavedLoadout, 'subclass' | 'armorMods'>) => {
    const items = ids.map((id) => profile.items.find((i) => i.id === id)).filter(Boolean) as Item[];
    const notes: string[] = [];
    if (ids.length > items.length) notes.push(`見つからないアイテム${ids.length - items.length}個`);
    try {
      await equipItems(profile, charId, items, setStatus);
      if (l?.armorMods) {
        const f = await applyArmorMods(profile, manifest, charId, l.armorMods, setStatus);
        if (f) notes.push(`MOD ${f}個を付けられませんでした`);
      }
      if (l?.subclass) {
        const f = await applySubclass(profile, manifest, charId, l.subclass, setStatus);
        if (f) notes.push(`サブクラスの${f}か所を設定できませんでした`);
      }
      setStatus(notes.length ? `装備しました(${notes.join('、')})` : '装備しました');
    } catch (e: any) { setStatus(e.message + (notes.length ? `(${notes.join('、')})` : '')); }
    onChanged();
  };
  const currentSubclass = () => {
    const s = profile.items.find((i) => i.owner === charId && i.equipped && i.slot === BUCKETS.subclass);
    return s ? { hash: s.hash, plugs: (s.sockets ?? []).map((x) => [x.index, x.plug] as [number, number]) } : undefined;
  };

  const saveResult = (r: OptResult, name: string) => {
    const weapons = profile.items.filter((i) => i.owner === charId && i.equipped && WEAPON_BUCKETS.includes(i.slot)).map((i) => i.id);
    const armorItems = r.ids.map((id) => profile.items.find((i) => i.id === id)!).filter(Boolean);
    setEditing(blank([...weapons, ...r.ids], { name, mods: r.mods, subclass: currentSubclass(), armorMods: planStatMods(manifest, armorItems, r.mods) }));
  };
  const equipResult = (r: OptResult) => {
    const armorItems = r.ids.map((id) => profile.items.find((i) => i.id === id)!).filter(Boolean);
    equip(r.ids, { armorMods: planStatMods(manifest, armorItems, r.mods) });
  };

  const mine = saved.filter((l) => l.classType === classType);

  return (
    <section>
      <div class="panel row">
        <div class="char-tabs">
          {profile.characters.map((c) => (
            <button class={c.id === charId ? 'on' : ''} onClick={() => setCharId(c.id)}>{CLASS_NAMES[c.classType]}</button>
          ))}
        </div>
        <div class="row">
          <button class={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>ロードアウト</button>
          <button class={view === 'builds' ? 'on' : ''} onClick={() => setView('builds')}>おすすめビルド</button>
          <button class={view === 'quick' ? 'on' : ''} onClick={() => setView('quick')}>かんたん作成</button>
          <button class={view === 'optimizer' ? 'on' : ''} onClick={() => setView('optimizer')}>詳細な最適化</button>
        </div>
      </div>
      {status && <p class="status">{status}</p>}

      {view === 'list' && (
        <>
          <div class="row">
            <button onClick={() => setEditing(blank([], { name: '新しいロードアウト' }))}>+ 新規作成</button>
            <button onClick={() => {
              const eq = profile.items.filter((i) => i.owner === charId && i.equipped && LOADOUT_SLOTS.includes(i.slot));
              const armorMods = Object.fromEntries(eq.filter((i) => i.sockets?.length && i.stats).map((i) => [i.id, i.sockets!.map((s) => [s.index, s.plug] as [number, number])]));
              setEditing(blank(eq.map((i) => i.id), { name: `${CLASS_NAMES[classType]} 現在の装備`, subclass: currentSubclass(), armorMods }));
            }}>現在の装備から作成</button>
          </div>
          {mine.length === 0 && <p class="muted">まだありません。</p>}
          <div class="list">
            {mine.map((l) => {
              const items = itemsOf(l);
              const weapons = WEAPON_BUCKETS.map((b) => items.find((i) => i.slot === b));
              const armor = items.filter((i) => i.stats);
              const base = armorTotal(armor);
              const stats = l.mods ? base.map((v, i) => v + (l.mods![i] ?? 0) * 10) : base;
              return (
                <div class="card">
                  <div class="row between">
                    <strong>{l.name}</strong>
                    <span class="row">
                      <button class="primary-sm" onClick={() => equip(l.itemIds, l)}>装備</button>
                      <button onClick={() => setEditing(l)}>編集</button>
                      <button class="ghost" onClick={() => upsert({ ...l, id: crypto.randomUUID(), name: `${l.name} のコピー` })}>複製</button>
                      <button class="ghost" onClick={() => confirm(`「${l.name}」を削除しますか?`) && persist(saved.filter((x) => x.id !== l.id))}>削除</button>
                    </span>
                  </div>
                  {l.subclass && <SubclassSummary plan={{ hash: l.subclass.hash, plugs: Object.fromEntries(l.subclass.plugs) }} manifest={manifest} size={22} />}
                  <div class="loadout-row">
                    {weapons.map((w) => (w ? <Icon def={w.def} size={40} /> : <span class="icon blank" style={{ width: 40, height: 40 }} />))}
                    <span class="sep" />
                    {armor.map((a) => <Icon def={a.def} size={40} />)}
                  </div>
                  {armor.length > 0 && <StatLine stats={stats} mods={l.mods} />}
                  {l.armorMods && <small class="muted">MOD設定あり({Object.keys(l.armorMods).length}部位)</small>}
                  {items.length < l.itemIds.length && <small class="error">見つからないアイテムが{l.itemIds.length - items.length}個あります</small>}
                  {l.note && <div class="tile-sub">{l.note}</div>}
                </div>
              );
            })}
          </div>
        </>
      )}

      {view === 'builds' && (
        <Builds profile={profile} manifest={manifest} classType={classType} characterId={charId}
          onSave={(l) => setEditing(l)} onEquip={(l) => equip(l.itemIds, l)} />
      )}

      {view === 'quick' && (
        <QuickBuild key={classType} profile={profile} manifest={manifest} classType={classType} characterId={charId}
          onSave={(r, name) => saveResult(r, `${CLASS_NAMES[classType]} ${name}`)} onEquip={equipResult} />
      )}

      {view === 'optimizer' && (
        <Optimizer key={classType} profile={profile} manifest={manifest} classType={classType}
          onSave={(r) => saveResult(r, `${CLASS_NAMES[classType]} ロードアウト`)} onEquip={equipResult} />
      )}

      {editing && (
        <LoadoutEditor profile={profile} manifest={manifest} characterId={charId} initial={editing} onClose={() => setEditing(null)}
          onSave={(l) => { upsert(l); setEditing(null); setView('list'); }} />
      )}
    </section>
  );
}
