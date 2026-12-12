import { useMemo, useRef, useState } from 'preact/hooks';
import { ARMOR_BUCKETS, CLASS_NAMES, STATS, TIER_EXOTIC } from '../config';
import type { ExoticMode, OptInput, OptResult, SetReq } from '../optimizer/core';
import { equipItems } from '../api/actions';
import { loadouts } from '../store';
import type { Item, Manifest, Profile, SavedLoadout } from '../types';
import { Icon, ItemTile } from '../ui';

interface Props { profile: Profile; manifest: Manifest; onChanged: () => void }

export function Loadouts({ profile, manifest, onChanged }: Props) {
  const [charId, setCharId] = useState(profile.characters[0]?.id ?? '');
  const char = profile.characters.find((c) => c.id === charId);
  const classType = char?.classType ?? 0;
  const [saved, setSaved] = useState<SavedLoadout[]>(loadouts.all());
  const [status, setStatus] = useState('');

  const persist = (list: SavedLoadout[]) => { loadouts.save(list); setSaved(list); };
  const saveLoadout = (name: string, itemIds: string[], stats?: number[]) => {
    persist([...saved, { id: crypto.randomUUID(), name, classType, itemIds, stats, createdAt: new Date().toISOString() }]);
  };

  const equip = async (ids: string[]) => {
    const items = ids.map((id) => profile.items.find((i) => i.id === id)).filter(Boolean) as Item[];
    if (items.length < ids.length) setStatus(`見つからないアイテムが${ids.length - items.length}個あります(分解済みなど)`);
    try {
      await equipItems(profile, charId, items, setStatus);
      setStatus('装備しました');
    } catch (e: any) {
      setStatus(e.message);
    }
    onChanged();
  };

  return (
    <section>
      <div class="panel row">
        <label>キャラ
          <select value={charId} onChange={(e) => setCharId(e.currentTarget.value)}>
            {profile.characters.map((c) => <option value={c.id}>{CLASS_NAMES[c.classType]} ({c.light})</option>)}
          </select>
        </label>
        <button onClick={() => {
          const ids = profile.items.filter((i) => i.owner === charId && i.equipped).map((i) => i.id);
          const name = prompt('ロードアウト名', `${CLASS_NAMES[classType]} 現在の装備`);
          if (name) saveLoadout(name, ids);
        }}>現在の装備を保存</button>
      </div>
      {status && <p class="status">{status}</p>}

      <Optimizer key={classType} profile={profile} manifest={manifest} classType={classType}
        onSave={(r) => { const name = prompt('ロードアウト名'); if (name) saveLoadout(name, r.ids, r.stats); }}
        onEquip={(r) => equip(r.ids)} />

      <h2>保存済みロードアウト</h2>
      {saved.filter((l) => l.classType === classType).length === 0 && <p class="muted">まだありません</p>}
      <div class="list">
        {saved.filter((l) => l.classType === classType).map((l) => (
          <div class="card">
            <div class="row between">
              <strong>{l.name}</strong>
              <span>
                <button onClick={() => equip(l.itemIds)}>装備</button>
                <button class="ghost" onClick={() => confirm(`「${l.name}」を削除しますか?`) && persist(saved.filter((x) => x.id !== l.id))}>削除</button>
              </span>
            </div>
            <div class="icons">
              {l.itemIds.map((id) => {
                const it = profile.items.find((i) => i.id === id);
                return it ? <Icon def={it.def} size={36} /> : <span class="icon blank" title="見つかりません" style={{ width: 36, height: 36 }} />;
              })}
            </div>
            {l.stats && <StatLine stats={l.stats} />}
          </div>
        ))}
      </div>
    </section>
  );
}

function StatLine({ stats, mods }: { stats: number[]; mods?: number[] }) {
  return (
    <div class="stats">
      {STATS.map((s, i) => (
        <span class="stat"><small>{s.name}</small> {stats[i]}{mods?.[i] ? <em> +{mods[i] * 10}</em> : null}</span>
      ))}
    </div>
  );
}

function Optimizer({ profile, manifest, classType, onSave, onEquip }: {
  profile: Profile; manifest: Manifest; classType: number;
  onSave: (r: OptResult) => void; onEquip: (r: OptResult) => void;
}) {
  const armor = useMemo(() => profile.items.filter((i) => i.stats && (i.def.c === classType || i.def.c === 3)), [profile, classType]);
  const exotics = useMemo(() => {
    const m = new Map<number, Item>();
    for (const a of armor) if (a.def.t === TIER_EXOTIC && !m.has(a.hash)) m.set(a.hash, a);
    return [...m.values()].sort((a, b) => a.slot - b.slot || a.def.n.localeCompare(b.def.n, 'ja'));
  }, [armor]);
  const sets = useMemo(() => {
    const m = new Map<number, number>();
    for (const a of armor) if (a.def.set) m.set(a.def.set, (m.get(a.def.set) ?? 0) + 1);
    return [...m.entries()].filter(([, n]) => n >= 2).map(([h]) => h);
  }, [armor]);

  const [targets, setTargets] = useState<number[]>(STATS.map(() => 0));
  const [exotic, setExotic] = useState<string>('any');
  const [setReqs, setSetReqs] = useState<SetReq[]>([]);
  const [modBudget, setModBudget] = useState(5);
  const [running, setRunning] = useState<number | null>(null);
  const [results, setResults] = useState<OptResult[] | null>(null);
  const [checked, setChecked] = useState(0);
  const worker = useRef<Worker | null>(null);

  const run = () => {
    worker.current?.terminate();
    const w = new Worker(new URL('../optimizer/worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    const ex: ExoticMode = exotic === 'any' ? { kind: 'any' } : exotic === 'none' ? { kind: 'none' } : { kind: 'item', hash: Number(exotic) };
    const input: OptInput = {
      slots: ARMOR_BUCKETS,
      items: armor.map((a) => ({ id: a.id, slot: a.slot, exotic: a.def.t === TIER_EXOTIC, hash: a.hash, set: a.def.set ?? 0, stats: a.stats! })),
      targets, setReqs, exotic: ex, modBudget, limit: 30,
    };
    setRunning(0);
    setResults(null);
    w.onmessage = (e) => {
      if (e.data.type === 'progress') setRunning(e.data.p);
      else { setResults(e.data.results); setChecked(e.data.checked); setRunning(null); w.terminate(); }
    };
    w.postMessage(input);
  };

  const byId = (id: string) => profile.items.find((i) => i.id === id)!;

  return (
    <div class="panel">
      <h2>防具の組み合わせ計算</h2>
      <div class="grid6">
        {STATS.map((s, i) => (
          <label>{s.name}
            <input type="number" min={0} max={200} step={10} value={targets[i]}
              onInput={(e) => { const t = [...targets]; t[i] = Number(e.currentTarget.value) || 0; setTargets(t); }} />
          </label>
        ))}
      </div>
      <label>エキゾチック
        <select value={exotic} onChange={(e) => setExotic(e.currentTarget.value)}>
          <option value="any">どれでも(なしも含む)</option>
          <option value="none">エキゾなし</option>
          {exotics.map((x) => <option value={x.hash}>{x.def.n}</option>)}
        </select>
      </label>
      <div>
        <div class="row between"><span>セット効果</span>
          {setReqs.length < 2 && sets.length > 0 && <button class="ghost" onClick={() => setSetReqs([...setReqs, { set: sets[0], count: 2 }])}>+ 追加</button>}
        </div>
        {sets.length === 0 && <p class="muted">2部位以上そろうセット防具がありません</p>}
        {setReqs.map((r, idx) => (
          <div class="row">
            <select value={r.set} onChange={(e) => { const a = [...setReqs]; a[idx] = { ...r, set: Number(e.currentTarget.value) }; setSetReqs(a); }}>
              {sets.map((h) => <option value={h}>{manifest.sets[h]?.n ?? h}</option>)}
            </select>
            <select value={r.count} onChange={(e) => { const a = [...setReqs]; a[idx] = { ...r, count: Number(e.currentTarget.value) }; setSetReqs(a); }}>
              <option value={2}>2部位</option><option value={4}>4部位</option>
            </select>
            <button class="ghost" onClick={() => setSetReqs(setReqs.filter((_, i) => i !== idx))}>✕</button>
            <small class="muted">{manifest.sets[r.set]?.p.filter((p) => p.c <= r.count).map((p) => p.n).join(' / ')}</small>
          </div>
        ))}
      </div>
      <label>ステータスMOD(+10)を使う数: {modBudget}
        <input type="range" min={0} max={5} value={modBudget} onInput={(e) => setModBudget(Number(e.currentTarget.value))} />
      </label>
      <button class="primary" onClick={run} disabled={running !== null}>
        {running !== null ? `計算中… ${Math.round(running * 100)}%` : '計算する'}
      </button>

      {results && (
        <div>
          <p class="muted">{checked.toLocaleString()}通りを確認、{results.length}件ヒット(必要MODが少なく合計値が高い順)</p>
          <div class="list">
            {results.map((r) => (
              <div class="card">
                <div class="icons">{r.ids.map((id) => <Icon def={byId(id).def} size={36} />)}</div>
                <StatLine stats={r.stats} mods={r.mods} />
                <div class="row between">
                  <small class="muted">合計 {r.total} · MOD {r.modsNeeded}個</small>
                  <span>
                    <button onClick={() => onSave(r)}>保存</button>
                    <button onClick={() => onEquip(r)}>装備</button>
                  </span>
                </div>
                <details><summary>内訳</summary>
                  {r.ids.map((id) => { const it = byId(id); return <ItemTile item={it} extra={<StatLine stats={it.stats!} />} />; })}
                </details>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
