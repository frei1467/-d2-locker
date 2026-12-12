import { useMemo, useState } from 'preact/hooks';
import { ARMOR_BUCKETS, SLOT_NAMES, TIER_EXOTIC } from '../../config';
import type { ExoticMode, OptResult, StatRule } from '../../optimizer/core';
import { runOptimizer } from '../../optimizer/run';
import type { Manifest, Profile } from '../../types';
import { Icon, ItemTile, StatLine } from '../../ui';

// ステータス番号: 0 武器, 1 体力, 2 クラス, 3 グレネード, 4 スーパー, 5 近接
interface Preset { key: string; name: string; desc: string; focus: number[]; priority: number[] }
const PRESETS: Preset[] = [
  { key: 'grenade', name: 'グレネード型', desc: 'グレネードを最優先、クラスと体力も確保', focus: [3], priority: [3, 2, 1, 4, 5, 0] },
  { key: 'melee', name: '近接型', desc: '近接を最優先、体力とクラスも確保', focus: [5], priority: [5, 1, 2, 3, 4, 0] },
  { key: 'super', name: 'スーパー型', desc: 'スーパーを最優先、グレネードも確保', focus: [4], priority: [4, 3, 2, 1, 5, 0] },
  { key: 'weapon', name: '武器型', desc: '武器ステータス最優先(武器の性能を伸ばす)', focus: [0], priority: [0, 1, 2, 3, 4, 5] },
  { key: 'tank', name: '耐久型', desc: '体力とクラスを高めて落ちにくく', focus: [1, 2], priority: [1, 2, 3, 0, 5, 4] },
  { key: 'balance', name: 'バランス型', desc: '6ステータスを満遍なく(各100まで)', focus: [], priority: [1, 2, 3, 0, 5, 4] },
];

const rulesFor = (p: Preset, strict: boolean): StatRule[] =>
  [0, 1, 2, 3, 4, 5].map((i) => {
    const focus = p.focus.includes(i);
    return { min: strict && focus ? 100 : 0, max: focus ? 200 : 100, ignored: false };
  });

interface Built { preset: Preset; results: OptResult[]; relaxed: boolean }

export function QuickBuild({ profile, manifest, classType, characterId, onSave, onEquip }: {
  profile: Profile; manifest: Manifest; classType: number; characterId: string;
  onSave: (r: OptResult, name: string) => void; onEquip: (r: OptResult) => void;
}) {
  const armor = useMemo(() => profile.items.filter((i) => i.stats && (i.def.c === classType || i.def.c === 3)), [profile, classType]);
  const equippedExotic = armor.find((a) => a.owner === characterId && a.equipped && a.def.t === TIER_EXOTIC);
  const [exoticChoice, setExoticChoice] = useState<'any' | 'none' | 'equipped'>(equippedExotic ? 'equipped' : 'any');
  const [modBudget, setModBudget] = useState(5);
  const [selected, setSelected] = useState<string[]>(PRESETS.map((p) => p.key));
  const [progress, setProgress] = useState<string | null>(null);
  const [built, setBuilt] = useState<Built[]>([]);
  const [alt, setAlt] = useState<Record<string, number>>({});
  const byId = (id: string) => profile.items.find((i) => i.id === id)!;

  const build = async () => {
    const exotic: ExoticMode = exoticChoice === 'none' ? { kind: 'none' }
      : exoticChoice === 'equipped' && equippedExotic ? { kind: 'item', hash: equippedExotic.hash } : { kind: 'any' };
    const items = armor.map((a) => ({ id: a.id, slot: a.slot, exotic: a.def.t === TIER_EXOTIC, hash: a.hash, set: a.def.set ?? 0, stats: a.stats! }));
    const out: Built[] = [];
    setBuilt([]); setAlt({});
    for (const p of PRESETS.filter((x) => selected.includes(x.key))) {
      setProgress(`${p.name} を計算中…`);
      const base = { slots: ARMOR_BUCKETS, items, priority: p.priority, setReqs: [], exotic, pinned: {}, excluded: [], modBudget, limit: 3 };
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
          <select value={exoticChoice} onChange={(e) => setExoticChoice(e.currentTarget.value as any)}>
            {equippedExotic && <option value="equipped">今のエキゾ({equippedExotic.def.n})</option>}
            <option value="any">おまかせ</option>
            <option value="none">なし</option>
          </select>
          <span>MOD</span>
          <select value={modBudget} onChange={(e) => setModBudget(Number(e.currentTarget.value))}>
            {[0, 1, 2, 3, 4, 5].map((n) => <option value={n}>{n}個まで</option>)}
          </select>
        </div>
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
