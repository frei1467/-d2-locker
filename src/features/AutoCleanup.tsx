import { useMemo, useState } from 'preact/hooks';
import { ARMOR_BUCKETS, CLASS_NAMES, SLOT_NAMES, STATS, WEAPON_BUCKETS } from '../config';
import { tags as tagStore } from '../store';
import type { Manifest, Profile } from '../types';
import { ItemTile, ownerLabel } from '../ui';
import { loadSettings, runAuto, saveSettings, type AutoResult, type AutoSettings, type CustomFilter, type Rule } from './autoCleanup';
import { armorKey } from './VaultCleanup';

export function AutoCleanup({ profile, manifest, onTagged }: { profile: Profile; manifest: Manifest; onTagged: () => void }) {
  const [s, setS] = useState<AutoSettings>(loadSettings);
  const update = (x: AutoSettings) => { setS(x); saveSettings(x); };
  const [result, setResult] = useState<AutoResult | null>(null);
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<CustomFilter | null>(null);
  const [msg, setMsg] = useState('');

  const vaultCount = profile.items.filter((i) => i.owner === 'vault' && (i.perkColumns || i.stats)).length;
  const allCount = profile.items.filter((i) => i.perkColumns || i.stats).length;
  const archetypes = useMemo(() => [...new Set(profile.items.filter((i) => i.stats).map((i) => armorKey(i, manifest).arch))].filter((a) => a && !a.startsWith('(')).sort(), [profile, manifest]);
  const weaponTypes = useMemo(() => [...new Set(profile.items.filter((i) => i.perkColumns).map((i) => i.def.tn ?? ''))].filter(Boolean).sort(), [profile]);

  const run = (fill = false) => { setResult(runAuto(profile, manifest, s, fill)); setUnchecked(new Set()); setMsg(''); };
  const moveRule = (idx: number, d: number) => {
    const rules = [...s.rules]; const to = idx + d;
    if (to < 0 || to >= rules.length) return;
    [rules[idx], rules[to]] = [rules[to], rules[idx]];
    update({ ...s, rules });
  };
  const customLabel = (c: CustomFilter) => [
    c.kind === 'armor' ? '防具' : '武器',
    c.classType !== undefined && c.classType >= 0 ? CLASS_NAMES[c.classType] : '',
    c.slot ? SLOT_NAMES[c.slot] : '',
    c.archetype ?? '', c.weaponType ?? '',
    c.third !== undefined && c.third >= 0 ? `第3:${STATS[c.third].name}` : '',
    c.tuning !== undefined && c.tuning >= 0 ? `チューニング:${STATS[c.tuning].name}` : '',
    c.maxTier !== undefined ? `ティア${c.maxTier}以下` : '',
  ].filter(Boolean).join(' / ');

  const groups = useMemo(() => {
    if (!result) return [];
    const order = [...s.rules.map((r) => r.id), 'fill'];
    return order.map((id) => ({ id, label: id === 'fill' ? '補充(保持価値の低い順)' : s.rules.find((r) => r.id === id)?.label ?? id, picks: result.picks.filter((p) => p.ruleId === id) })).filter((g) => g.picks.length);
  }, [result, s]);

  const applyTags = () => {
    const ids = (result?.picks ?? []).map((p) => p.item.id).filter((id) => !unchecked.has(id));
    for (const id of ids) tagStore.set(id, 'junk');
    setMsg(`${ids.length}個に分解マークを付けました`);
    onTagged();
  };

  return (
    <div>
      <div class="panel">
        <div class="row">
          <label class="mini">対象
            <select value={s.scope} onChange={(e) => update({ ...s, scope: e.currentTarget.value as any })}>
              <option value="vault">保管庫のみ(現在 {vaultCount}個)</option>
              <option value="all">キャラの所持品も含む(現在 {allCount}個)</option>
            </select>
          </label>
          <label class="mini">目標<input type="number" min={0} value={s.target} onInput={(e) => update({ ...s, target: Number(e.currentTarget.value) || 0 })} />個</label>
          <label class="check"><input type="checkbox" checked={s.protectLocked} onChange={(e) => update({ ...s, protectLocked: e.currentTarget.checked })} /> ロック中を保護</label>
        </div>
        <p class="muted">常に保護: 装備中、ロードアウトで使用中、「残す」、ウィッシュ一致、各エキゾの一番良い1つ。</p>

        <h2>条件(上から順に適用)</h2>
        <div class="stat-rules">
          {s.rules.map((r: Rule, idx) => (
            <div class={r.enabled ? 'stat-rule' : 'stat-rule ignored'}>
              <span class="prio">
                <button class="ghost tiny" disabled={idx === 0} onClick={() => moveRule(idx, -1)}>▲</button>
                <button class="ghost tiny" disabled={idx === s.rules.length - 1} onClick={() => moveRule(idx, 1)}>▼</button>
              </span>
              <label class="check"><input type="checkbox" checked={r.enabled} onChange={(e) => update({ ...s, rules: s.rules.map((x) => (x.id === r.id ? { ...x, enabled: e.currentTarget.checked } : x)) })} /> {r.label}</label>
              {r.custom && <button class="ghost tiny" onClick={() => update({ ...s, rules: s.rules.filter((x) => x.id !== r.id) })}>削除</button>}
            </div>
          ))}
        </div>
        {!adding && <button class="ghost" onClick={() => setAdding({ kind: 'armor', classType: -1, third: -1, tuning: -1 })}>+ 条件を追加</button>}
        {adding && (
          <div class="panel">
            <div class="row">
              <select value={adding.kind} onChange={(e) => setAdding({ kind: e.currentTarget.value as any, classType: -1, third: -1, tuning: -1 })}>
                <option value="armor">防具</option><option value="weapon">武器</option>
              </select>
              <select value={adding.slot ?? 0} onChange={(e) => setAdding({ ...adding, slot: Number(e.currentTarget.value) || undefined })}>
                <option value={0}>全部位/スロット</option>
                {(adding.kind === 'armor' ? ARMOR_BUCKETS : WEAPON_BUCKETS).map((b) => <option value={b}>{SLOT_NAMES[b]}</option>)}
              </select>
              {adding.kind === 'armor' ? (
                <>
                  <select value={adding.classType} onChange={(e) => setAdding({ ...adding, classType: Number(e.currentTarget.value) })}>
                    <option value={-1}>全クラス</option>{CLASS_NAMES.map((n, i) => <option value={i}>{n}</option>)}
                  </select>
                  <select value={adding.archetype ?? ''} onChange={(e) => setAdding({ ...adding, archetype: e.currentTarget.value || undefined })}>
                    <option value="">全アーキタイプ</option>{archetypes.map((a) => <option>{a}</option>)}
                  </select>
                  <select value={adding.third} onChange={(e) => setAdding({ ...adding, third: Number(e.currentTarget.value) })}>
                    <option value={-1}>第3: すべて</option>{STATS.map((x, i) => <option value={i}>第3: {x.name}</option>)}
                  </select>
                  <select value={adding.tuning} onChange={(e) => setAdding({ ...adding, tuning: Number(e.currentTarget.value) })}>
                    <option value={-1}>チューニング: すべて</option>{STATS.map((x, i) => <option value={i}>チューニング: {x.name}</option>)}
                  </select>
                </>
              ) : (
                <select value={adding.weaponType ?? ''} onChange={(e) => setAdding({ ...adding, weaponType: e.currentTarget.value || undefined })}>
                  <option value="">全武器種</option>{weaponTypes.map((t) => <option>{t}</option>)}
                </select>
              )}
              <select value={adding.maxTier ?? -1} onChange={(e) => { const v = Number(e.currentTarget.value); setAdding({ ...adding, maxTier: v < 0 ? undefined : v }); }}>
                <option value={-1}>ティア指定なし</option>{[0, 1, 2, 3, 4].map((t) => <option value={t}>ティア{t}以下</option>)}
              </select>
            </div>
            <div class="row">
              <button onClick={() => { update({ ...s, rules: [...s.rules, { id: crypto.randomUUID(), enabled: true, custom: adding, label: customLabel(adding) }] }); setAdding(null); }}>追加</button>
              <button class="ghost" onClick={() => setAdding(null)}>キャンセル</button>
            </div>
          </div>
        )}
        <button class="primary wide" onClick={() => run(false)}>分解候補を抽出</button>
      </div>

      {result && (
        <div>
          <div class="panel">
            <p>対象 {result.poolSize}個 → 目標 {s.target}個: <strong>{result.needed}個</strong>減らす必要があります(保護 {result.protectedCount}個)</p>
            <p>抽出 <strong>{result.picks.length}個</strong>{result.shortfall > 0 ? <span class="error"> / あと{result.shortfall}個足りません</span> : ' / 目標に届きます'}</p>
            {result.shortfall > 0 && <button onClick={() => run(true)}>残りを保持価値の低い順に自動で埋める</button>}
            {result.picks.length > 0 && <button class="primary-sm" onClick={applyTags}>チェックした{result.picks.length - unchecked.size}個に分解マーク</button>}
            {msg && <p class="status">{msg}</p>}
          </div>
          {groups.map((g) => (
            <div>
              <h2>{g.label}({g.picks.length})</h2>
              <div class="list">
                {g.picks.map((pk) => (
                  <div class="card">
                    <label class="check">
                      <input type="checkbox" checked={!unchecked.has(pk.item.id)} onChange={(e) => {
                        const u = new Set(unchecked); e.currentTarget.checked ? u.delete(pk.item.id) : u.add(pk.item.id); setUnchecked(u);
                      }} />
                      <ItemTile item={pk.item} extra={<div class="tile-sub">{ownerLabel(pk.item, profile.characters)} · {SLOT_NAMES[pk.item.slot]}</div>} />
                    </label>
                    <small class="muted">{pk.reason}</small>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
