import { useMemo, useRef, useState } from 'preact/hooks';
import { ARMOR_BUCKETS, SLOT_NAMES, STATS, TIER_EXOTIC } from '../../config';
import type { ExoticMode, OptInput, OptResult, SetReq, StatRule } from '../../optimizer/core';
import type { Item, Manifest, Profile } from '../../types';
import { Icon, ItemTile, Modal, StatLine } from '../../ui';

const PREF_KEY = 'd2l.optimizer';
interface Prefs { rules: StatRule[]; priority: number[]; modBudget: number }
const defaultPrefs = (): Prefs => ({ rules: STATS.map(() => ({ min: 0, max: 200, ignored: false })), priority: STATS.map((_, i) => i), modBudget: 5 });
const loadPrefs = (): Prefs => { try { return { ...defaultPrefs(), ...JSON.parse(localStorage.getItem(PREF_KEY) || '{}') }; } catch { return defaultPrefs(); } };

export function Optimizer({ profile, manifest, classType, onSave, onEquip }: {
  profile: Profile; manifest: Manifest; classType: number;
  onSave: (r: OptResult) => void; onEquip: (r: OptResult) => void;
}) {
  const armor = useMemo(() => profile.items.filter((i) => i.stats && (i.def.c === classType || i.def.c === 3)), [profile, classType]);
  const exotics = useMemo(() => {
    const m = new Map<number, Item>();
    for (const a of armor) if (a.def.t === TIER_EXOTIC && !m.has(a.hash)) m.set(a.hash, a);
    return [...m.values()].sort((a, b) => ARMOR_BUCKETS.indexOf(a.slot) - ARMOR_BUCKETS.indexOf(b.slot) || a.def.n.localeCompare(b.def.n, 'ja'));
  }, [armor]);
  const sets = useMemo(() => {
    const m = new Map<number, number>();
    for (const a of armor) if (a.def.set) m.set(a.def.set, (m.get(a.def.set) ?? 0) + 1);
    return [...m.entries()].filter(([, n]) => n >= 2).map(([h]) => h);
  }, [armor]);

  const [prefs, setPrefsState] = useState<Prefs>(loadPrefs);
  const setPrefs = (p: Prefs) => { setPrefsState(p); localStorage.setItem(PREF_KEY, JSON.stringify(p)); };
  const [exotic, setExotic] = useState<ExoticMode>({ kind: 'any' });
  const [exoticPicker, setExoticPicker] = useState(false);
  const [setReqs, setSetReqs] = useState<SetReq[]>([]);
  const [pinned, setPinned] = useState<Record<number, string>>({});
  const [excluded, setExcluded] = useState<string[]>([]);
  const [running, setRunning] = useState<number | null>(null);
  const [out, setOut] = useState<{ results: OptResult[]; checked: number; perSlot: number[] } | null>(null);
  const [shown, setShown] = useState(10);
  const worker = useRef<Worker | null>(null);
  const byId = (id: string) => profile.items.find((i) => i.id === id)!;

  const run = () => {
    worker.current?.terminate();
    const w = new Worker(new URL('../../optimizer/worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    const input: OptInput = {
      slots: ARMOR_BUCKETS,
      items: armor.map((a) => ({ id: a.id, slot: a.slot, exotic: a.def.t === TIER_EXOTIC, hash: a.hash, set: a.def.set ?? 0, stats: a.stats! })),
      rules: prefs.rules, priority: prefs.priority, setReqs, exotic, pinned, excluded, modBudget: prefs.modBudget, limit: 100,
    };
    setRunning(0); setOut(null); setShown(10);
    w.onmessage = (e) => {
      if (e.data.type === 'progress') setRunning(e.data.p);
      else { setOut(e.data); setRunning(null); w.terminate(); }
    };
    w.postMessage(input);
  };

  const move = (pos: number, d: number) => {
    const p = [...prefs.priority];
    const to = pos + d;
    if (to < 0 || to >= p.length) return;
    [p[pos], p[to]] = [p[to], p[pos]];
    setPrefs({ ...prefs, priority: p });
  };
  const setRule = (i: number, r: Partial<StatRule>) => {
    const rules = prefs.rules.map((x, k) => (k === i ? { ...x, ...r } : x));
    setPrefs({ ...prefs, rules });
  };

  const exoticLabel = exotic.kind === 'any' ? 'どれでも' : exotic.kind === 'none' ? 'エキゾなし' : manifest.items[exotic.hash]?.n;
  const exoticDef = exotic.kind === 'item' ? manifest.items[exotic.hash] : undefined;

  return (
    <div>
      <div class="panel">
        <div class="row between">
          <span>エキゾチック</span>
          <button class="exotic-pick" onClick={() => setExoticPicker(true)}>
            {exoticDef && <Icon def={exoticDef} size={28} />} {exoticLabel} ▾
          </button>
        </div>

        <h2>ステータス(上ほど優先)</h2>
        <div class="stat-rules">
          {prefs.priority.map((i, pos) => {
            const r = prefs.rules[i];
            return (
              <div class={r.ignored ? 'stat-rule ignored' : 'stat-rule'}>
                <span class="prio">
                  <button class="ghost tiny" onClick={() => move(pos, -1)} disabled={pos === 0}>▲</button>
                  <button class="ghost tiny" onClick={() => move(pos, 1)} disabled={pos === prefs.priority.length - 1}>▼</button>
                </span>
                <strong class="stat-name">{STATS[i].name}</strong>
                <label class="mini">最小<input type="number" min={0} max={200} step={10} value={r.min} disabled={r.ignored}
                  onInput={(e) => setRule(i, { min: Math.max(0, Math.min(200, Number(e.currentTarget.value) || 0)) })} /></label>
                <label class="mini">最大<input type="number" min={0} max={200} step={10} value={r.max} disabled={r.ignored}
                  onInput={(e) => setRule(i, { max: Math.max(0, Math.min(200, Number(e.currentTarget.value) || 0)) })} /></label>
                <label class="check"><input type="checkbox" checked={r.ignored} onChange={(e) => setRule(i, { ignored: e.currentTarget.checked })} />無視</label>
              </div>
            );
          })}
        </div>
        <p class="muted">最大値を超えた分は評価に入れません。無視したステータスは評価にも絞り込みにも使いません。</p>

        <div class="row between"><h2>セット効果</h2>
          {setReqs.length < 2 && sets.length > 0 && <button class="ghost" onClick={() => setSetReqs([...setReqs, { set: sets[0], count: 2 }])}>+ 追加</button>}
        </div>
        {sets.length === 0 && <p class="muted">2部位以上そろうセット防具がありません</p>}
        {setReqs.map((r, idx) => (
          <div>
            <div class="row">
              <select value={r.set} onChange={(e) => { const a = [...setReqs]; a[idx] = { ...r, set: Number(e.currentTarget.value) }; setSetReqs(a); }}>
                {sets.map((h) => <option value={h}>{manifest.sets[h]?.n ?? h}</option>)}
              </select>
              <select value={r.count} onChange={(e) => { const a = [...setReqs]; a[idx] = { ...r, count: Number(e.currentTarget.value) }; setSetReqs(a); }}>
                <option value={2}>2部位</option><option value={4}>4部位</option>
              </select>
              <button class="ghost" onClick={() => setSetReqs(setReqs.filter((_, i) => i !== idx))}>✕</button>
            </div>
            {manifest.sets[r.set]?.p.filter((p) => p.c <= r.count).map((p) => <div class="tile-sub">{p.c}部位: <strong>{p.n}</strong> {p.d}</div>)}
          </div>
        ))}

        <label>ステータスMOD(+10)の自動割り当て: {prefs.modBudget}個
          <input type="range" min={0} max={5} value={prefs.modBudget} onInput={(e) => setPrefs({ ...prefs, modBudget: Number(e.currentTarget.value) })} />
        </label>

        {(Object.keys(pinned).length > 0 || excluded.length > 0) && (
          <div class="chips">
            {Object.entries(pinned).map(([slot, id]) => <button class="chip on" onClick={() => { const p = { ...pinned }; delete p[Number(slot)]; setPinned(p); }}>📌 {byId(id)?.def.n} ✕</button>)}
            {excluded.map((id) => <button class="chip" onClick={() => setExcluded(excluded.filter((x) => x !== id))}>除外: {byId(id)?.def.n} ✕</button>)}
          </div>
        )}

        <button class="primary wide" onClick={run} disabled={running !== null}>
          {running !== null ? `計算中… ${Math.round(running * 100)}%` : '組み合わせを計算'}
        </button>
      </div>

      {out && (
        <div>
          <p class="muted">候補 {out.perSlot.join(' × ')}、{out.checked.toLocaleString()}通りを確認 → 上位{out.results.length}件</p>
          {out.results.length === 0 && <p class="error">条件を満たす組み合わせがありません。最小値を下げるか、MODの数を増やしてください。</p>}
          <div class="list">
            {out.results.slice(0, shown).map((r, idx) => (
              <div class="card">
                <div class="row between"><strong>#{idx + 1}</strong>
                  <span><button onClick={() => onSave(r)}>保存</button> <button onClick={() => onEquip(r)}>装備</button></span>
                </div>
                <StatLine stats={r.stats} mods={r.mods} />
                <div class="result-items">
                  {r.ids.map((id) => {
                    const it = byId(id);
                    return (
                      <div class="result-item">
                        <ItemTile item={it} extra={<div class="tile-sub">{SLOT_NAMES[it.slot]}{it.def.set ? ` · ${manifest.sets[it.def.set]?.n ?? ''}` : ''}</div>} />
                        <span>
                          <button class="ghost tiny" title="この部位を固定" onClick={() => setPinned({ ...pinned, [it.slot]: it.id })}>📌</button>
                          <button class="ghost tiny" title="この防具を除外" onClick={() => setExcluded([...excluded, it.id])}>✕</button>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          {out.results.length > shown && <button class="more" onClick={() => setShown(shown + 10)}>もっと見る</button>}
        </div>
      )}

      {exoticPicker && (
        <Modal title="エキゾチックを選ぶ" onClose={() => setExoticPicker(false)}>
          <div class="row">
            <button class={exotic.kind === 'any' ? 'on' : ''} onClick={() => { setExotic({ kind: 'any' }); setExoticPicker(false); }}>どれでも</button>
            <button class={exotic.kind === 'none' ? 'on' : ''} onClick={() => { setExotic({ kind: 'none' }); setExoticPicker(false); }}>エキゾなし</button>
          </div>
          {ARMOR_BUCKETS.map((slot) => {
            const list = exotics.filter((x) => x.slot === slot);
            if (!list.length) return null;
            return (
              <>
                <h2>{SLOT_NAMES[slot]}</h2>
                <div class="exotic-grid">
                  {list.map((x) => (
                    <button class={exotic.kind === 'item' && exotic.hash === x.hash ? 'exotic-cell on' : 'exotic-cell'}
                      onClick={() => { setExotic({ kind: 'item', hash: x.hash }); setExoticPicker(false); }}>
                      <Icon def={x.def} size={48} /><small>{x.def.n}</small>
                    </button>
                  ))}
                </div>
              </>
            );
          })}
        </Modal>
      )}
    </div>
  );
}
