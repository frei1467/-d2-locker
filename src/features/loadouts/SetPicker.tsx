import { useMemo } from 'preact/hooks';
import type { SetReq } from '../../optimizer/core';
import type { Item, Manifest } from '../../types';

/** セット効果の指定(最大2つ) */
export function SetPicker({ armor, manifest, value, onChange }: {
  armor: Item[]; manifest: Manifest; value: SetReq[]; onChange: (v: SetReq[]) => void;
}) {
  const sets = useMemo(() => {
    const m = new Map<number, number>();
    for (const a of armor) if (a.def.set) m.set(a.def.set, (m.get(a.def.set) ?? 0) + 1);
    return [...m.entries()].filter(([, n]) => n >= 2).map(([h]) => h)
      .sort((a, b) => (manifest.sets[a]?.n ?? '').localeCompare(manifest.sets[b]?.n ?? '', 'ja'));
  }, [armor, manifest]);
  const update = (idx: number, r: SetReq) => { const a = [...value]; a[idx] = r; onChange(a); };

  return (
    <div>
      <div class="row between"><h2>セット効果</h2>
        {value.length < 2 && sets.length > 0 && <button class="ghost" onClick={() => onChange([...value, { set: sets[0], count: 2 }])}>+ 追加</button>}
      </div>
      {sets.length === 0 && <p class="muted">2部位以上そろうセット防具がありません</p>}
      {value.map((r, idx) => (
        <div>
          <div class="row">
            <select value={r.set} onChange={(e) => update(idx, { ...r, set: Number(e.currentTarget.value) })}>
              {sets.map((h) => <option value={h}>{manifest.sets[h]?.n ?? h}</option>)}
            </select>
            <select value={r.count} onChange={(e) => update(idx, { ...r, count: Number(e.currentTarget.value) })}>
              <option value={2}>2部位</option><option value={4}>4部位</option>
            </select>
            <button class="ghost" onClick={() => onChange(value.filter((_, i) => i !== idx))}>✕</button>
          </div>
          {manifest.sets[r.set]?.p.filter((p) => p.c <= r.count).map((p) => <div class="tile-sub">{p.c}部位: <strong>{p.n}</strong> {p.d}</div>)}
        </div>
      ))}
    </div>
  );
}
