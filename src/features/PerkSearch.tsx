import { useMemo, useState } from 'preact/hooks';
import { WEAPON_BUCKETS, SLOT_NAMES } from '../config';
import type { Item, Manifest, Profile } from '../types';
import { Icon, ItemTile, ownerLabel } from '../ui';

const norm = (s: string) => s.normalize('NFKC').toLowerCase();

export function PerkSearch({ profile, manifest }: { profile: Profile; manifest: Manifest }) {
  const weapons = useMemo(() => profile.items.filter((i) => i.perkColumns), [profile]);
  // 手持ち武器に出てくるパーク名の一覧(強化版も同名でまとめる)
  const perkNames = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of weapons) for (const col of w.perkColumns!) for (const h of col) {
      const n = manifest.items[h]?.n;
      if (n && !m.has(n)) m.set(n, h);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ja'));
  }, [weapons, manifest]);

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [slot, setSlot] = useState(0);
  const [nameFilter, setNameFilter] = useState('');

  const suggestions = query
    ? perkNames.filter(([n]) => norm(n).includes(norm(query)) && !selected.includes(n)).slice(0, 12)
    : [];

  const results = useMemo(() => {
    if (!selected.length && !nameFilter) return [];
    return weapons.filter((w) => {
      if (slot && w.slot !== slot) return false;
      if (nameFilter && !norm(w.def.n + (w.def.tn ?? '')).includes(norm(nameFilter))) return false;
      const names = w.perkColumns!.map((col) => new Set(col.map((h) => manifest.items[h]?.n)));
      // 同じ列のパークを2つ選んだ場合は両立しないので、別々の列に割り当てられるか確認
      const used = new Set<number>();
      const assign = (k: number): boolean => {
        if (k === selected.length) return true;
        for (let c = 0; c < names.length; c++) {
          if (used.has(c) || !names[c].has(selected[k])) continue;
          used.add(c);
          if (assign(k + 1)) return true;
          used.delete(c);
        }
        return false;
      };
      return assign(0);
    });
  }, [weapons, selected, slot, nameFilter, manifest]);

  return (
    <section>
      <div class="panel">
        <label>パークを追加
          <input value={query} onInput={(e) => setQuery(e.currentTarget.value)} placeholder="例: 無頼, キルクリップ" />
        </label>
        {suggestions.length > 0 && (
          <div class="suggest">
            {suggestions.map(([n, h]) => (
              <button class="chip" onClick={() => { setSelected([...selected, n]); setQuery(''); }}>
                <Icon def={manifest.items[h]} size={20} /> {n}
              </button>
            ))}
          </div>
        )}
        <div class="chips">
          {selected.map((n) => (
            <button class="chip on" onClick={() => setSelected(selected.filter((x) => x !== n))}>{n} ✕</button>
          ))}
        </div>
        <div class="row">
          <select value={slot} onChange={(e) => setSlot(Number(e.currentTarget.value))}>
            <option value={0}>全スロット</option>
            {WEAPON_BUCKETS.map((b) => <option value={b}>{SLOT_NAMES[b]}</option>)}
          </select>
          <input value={nameFilter} onInput={(e) => setNameFilter(e.currentTarget.value)} placeholder="武器名・武器種で絞り込み" />
        </div>
        <p class="muted">選んだパークをすべて同時に付けられる武器を表示します(同じ列のパークは両立不可として判定)。</p>
      </div>
      <p class="muted">{selected.length || nameFilter ? `${results.length}件` : ''}</p>
      <div class="list">
        {results.map((w) => <WeaponRow w={w} manifest={manifest} selected={selected} profile={profile} />)}
      </div>
    </section>
  );
}

function WeaponRow({ w, manifest, selected, profile }: { w: Item; manifest: Manifest; selected: string[]; profile: Profile }) {
  return (
    <div class="card">
      <ItemTile item={w} extra={<div class="tile-sub">{ownerLabel(w, profile.characters)}</div>} />
      <div class="perk-cols">
        {w.perkColumns!.map((col) => (
          <div class="perk-col">
            {col.map((h) => {
              const d = manifest.items[h];
              const hit = d && selected.includes(d.n);
              return <span class={hit ? 'perk hit' : 'perk'} title={d?.d}><Icon def={d} size={22} /> {d?.n}</span>;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
