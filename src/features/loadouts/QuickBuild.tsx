import { useMemo, useState } from 'preact/hooks';
import { ARMOR_BUCKETS, SLOT_NAMES, TIER_EXOTIC } from '../../config';
import type { ExoticMode, OptResult, SetReq, StatRule } from '../../optimizer/core';
import { runOptimizer } from '../../optimizer/run';
import type { Manifest, Profile } from '../../types';
import { Icon, ItemTile, StatLine } from '../../ui';
import { ExoticPicker } from './ExoticPicker';
import { SetPicker } from './SetPicker';

// ステータス番号: 0 武器, 1 体力, 2 クラス, 3 グレネード, 4 スーパー, 5 近接
/** focus: 100以上を目指す / boost: 100を超えても評価する */
interface Preset { key: string; name: string; desc: string; focus: number[]; boost?: number[]; priority: number[] }
const PRESETS: Preset[] = [
  { key: 'grenade', name: 'グレネード型', desc: 'グレネードを最優先、次にクラス', focus: [3], priority: [3, 2, 4, 5, 0, 1] },
  { key: 'melee', name: '近接型', desc: '近接を最優先、次にクラス', focus: [5], priority: [5, 2, 3, 4, 0, 1] },
  { key: 'super', name: 'スーパー型', desc: 'スーパーを最優先、次にグレネード', focus: [4], priority: [4, 3, 2, 5, 0, 1] },
  { key: 'weapon', name: '武器型', desc: '武器ステータス最優先(武器の性能を伸ばす)', focus: [0], priority: [0, 2, 3, 4, 5, 1] },
  { key: 'dps', name: 'DPS型', desc: '武器を最優先、次にスーパー、グレネード', focus: [0], boost: [4, 3], priority: [0, 4, 3, 2, 5, 1] },
  { key: 'balance', name: 'バランス型', desc: '体力以外の5ステータスを満遍なく(各100まで)', focus: [], priority: [2, 3, 4, 5, 0, 1] },
];

const rulesFor = (p: Preset, strict: boolean): StatRule[] =>
  [0, 1, 2, 3, 4, 5].map((i) => {
    const focus = p.focus.includes(i);
    // 体力(1)はどの型でも優先しないので評価から外す
    return { min: strict && focus ? 100 : 0, max: focus || p.boost?.includes(i) ? 200 : 100, ignored: i === 1 };
  });

interface Built { preset: Preset; results: OptResult[]; relaxed: boolean }

export function QuickBuild({ profile, manifest, classType, characterId, onSave, onEquip }: {
  profile: Profile; manifest: Manifest; classType: number; characterId: string;
  onSave: (r: OptResult, name: string) => void; onEquip: (r: OptResult) => void;
}) {
  const armor = useMemo(() => profile.items.filter((i) => i.stats && (i.def.c === classType || i.def.c === 3)), [profile, classType]);
  const equippedExotic = armor.find((a) => a.owner === characterId && a.equipped && a.def.t === TIER_EXOTIC);
  const [exotic, setExotic] = useState<ExoticMode>(equippedExotic ? { kind: 'item', hash: equippedExotic.hash } : { kind: 'any' });
  const [modBudget, setModBudget] = useState(5);
  const [setReqs, setSetReqs] = useState<SetReq[]>([]);
  const [selected, setSelected] = useState<string[]>(PRESETS.map((p) => p.key));
  const [progress, setProgress] = useState<string | null>(null);
  const [built, setBuilt] = useState<Built[]>([]);
  const [alt, setAlt] = useState<Record<string, number>>({});
  const byId = (id: string) => profile.items.find((i) => i.id === id)!;

  const build = async () => {
    const items = armor.map((a) => ({ id: a.id, slot: a.slot, exotic: a.def.t === TIER_EXOTIC, hash: a.hash, set: a.def.set ?? 0, stats: a.stats! }));
    const out: Built[] = [];
    setBuilt([]); setAlt({});
    for (const p of PRESETS.filter((x) => selected.includes(x.key))) {
      setProgress(`${p.name} を計算中…`);
      const base = { slots: ARMOR_BUCKETS, items, priority: p.priority, setReqs, exotic, pinned: {}, excluded: [], modBudget, limit: 3 };
      let r = await runOptimizer({ ...base, rules: rulesFor(p, true) });
      let relaxed = false;
      // 届かないときは最低値を外して、できるだけ近い組み合わせを出す
      if (!r.results.length && p.focus.length) { r = await runOptimizer({ ...base, rules: rulesFor(p, false) }); relaxed = true; }
      out.push({ preset: p, results: r.results, relaxed });
      setBuilt([...out]);
    }
    setProgress(null);
  };

  return (
    <div>
      <div class="panel">
        <p class="muted">プレイスタイルを選ぶと、手持ちの防具からおすすめの組み合わせを自動で作ります。</p>
        <div class="chips">
          {PRESETS.map((p) => {
            const on = selected.includes(p.key);
            return <button class={on ? 'chip on' : 'chip'} onClick={() => setSelected(on ? selected.filter((k) => k !== p.key) : [...selected, p.key])}>{p.name}</button>;
          })}
        </div>
        <div class="row">
          <span>エキゾ</span>
          <ExoticPicker armor={armor} manifest={manifest} value={exotic} onChange={setExotic} />
          <span>MOD</span>
          <select value={modBudget} onChange={(e) => setModBudget(Number(e.currentTarget.value))}>
            {[0, 1, 2, 3, 4, 5].map((n) => <option value={n}>{n}個まで</option>)}
          </select>
        </div>
        <SetPicker armor={armor} manifest={manifest} value={setReqs} onChange={setSetReqs} />
        <button class="primary wide" disabled={!!progress || !selected.length} onClick={build}>{progress ?? 'おすすめを作る'}</button>
      </div>

      <div class="list">
        {built.map((b) => {
          const idx = alt[b.preset.key] ?? 0;
          const r = b.results[idx];
          return (
            <div class="card">
              <div class="row between">
                <span><strong>{b.preset.name}</strong> <small class="muted">{b.preset.desc}</small></span>
                {b.results.length > 1 && (
                  <span class="row">
                    {b.results.map((_, i) => <button class={i === idx ? 'tiny on' : 'tiny ghost'} onClick={() => setAlt({ ...alt, [b.preset.key]: i })}>案{i + 1}</button>)}
                  </span>
                )}
              </div>
              {!r && <p class="muted">組み合わせが見つかりませんでした。</p>}
              {b.relaxed && r && <small class="muted">重視するステータスを100にできる組み合わせがないため、できるだけ近いものを出しています。</small>}
              {r && (
                <>
                  <StatLine stats={r.stats} mods={r.mods} />
                  <div class="loadout-row">{r.ids.map((id) => <Icon def={byId(id).def} size={36} />)}</div>
                  <details><summary>内訳</summary>
                    {r.ids.map((id) => { const it = byId(id); return <ItemTile item={it} extra={<div class="tile-sub">{SLOT_NAMES[it.slot]}{it.def.set ? ` · ${manifest.sets[it.def.set]?.n ?? ""}` : ""}</div>} />; })}
                  </details>
                  <div class="row">
                    <button class="primary-sm" onClick={() => onEquip(r)}>装備</button>
                    <button onClick={() => onSave(r, b.preset.name)}>保存</button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
