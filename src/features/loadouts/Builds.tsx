import { useEffect, useState } from 'preact/hooks';
import { CLASS_NAMES } from '../../config';
import { loadBuilds, parseDimLink, planBuild, type BuildPlan, type BuildSpec } from '../../builds';
import type { Manifest, Profile, SavedLoadout } from '../../types';
import { Icon, StatLine } from '../../ui';
import { SubclassSummary } from './SubclassEditor';

const STAT_NAMES = ['武器', '体力', 'クラス', 'グレネード', 'スーパー', '近接'];

export function Builds({ profile, manifest, classType, characterId, onSave, onEquip }: {
  profile: Profile; manifest: Manifest; classType: number; characterId: string;
  onSave: (l: SavedLoadout) => void; onEquip: (l: SavedLoadout) => void;
}) {
  const [builds, setBuilds] = useState<BuildSpec[]>([]);
  const [allClasses, setAllClasses] = useState(false);
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [plans, setPlans] = useState<Record<string, BuildPlan>>({});
  const [imported, setImported] = useState<BuildSpec[]>([]);

  useEffect(() => { loadBuilds().then(setBuilds); }, []);

  const make = async (b: BuildSpec) => {
    setBusy(b.id);
    try { const plan = await planBuild(b, profile, manifest, characterId); setPlans({ ...plans, [b.id]: plan }); }
    catch (e: any) { setPlans({ ...plans, [b.id]: { loadout: null as any, warnings: [e.message] } }); }
    setBusy(null);
  };
  const importLink = async () => {
    setLinkError('');
    try {
      const spec = await parseDimLink(link, manifest);
      setImported([spec, ...imported.filter((x) => x.id !== spec.id)]);
      setLink('');
      await make(spec);
    } catch (e: any) { setLinkError(e.message); }
  };

  const list = [...imported, ...builds.filter((b) => allClasses || b.classType === classType)];

  return (
    <div>
      <div class="panel">
        <strong>DIMの共有リンクから取り込む</strong>
        <p class="muted">YouTubeの概要欄などにあるDIMのロードアウトリンクを貼ると、手持ちで近い構成を作ります。</p>
        <div class="row">
          <input value={link} onInput={(e) => setLink(e.currentTarget.value)} placeholder="https://app.destinyitemmanager.com/loadouts?loadout=..." />
          <button disabled={!link} onClick={importLink}>取り込む</button>
        </div>
        {linkError && <p class="error">{linkError}</p>}
      </div>

      <div class="row between">
        <h2>おすすめビルド</h2>
        <label class="check"><input type="checkbox" checked={allClasses} onChange={(e) => setAllClasses(e.currentTarget.checked)} /> 全クラス</label>
      </div>
      {list.length === 0 && <p class="muted">このクラスのビルドはまだありません。</p>}
      <div class="list">
        {list.map((b) => {
          const plan = plans[b.id];
          return (
            <div class="card">
              <div class="row between">
                <span><strong>{b.title}</strong> <small class="muted">{CLASS_NAMES[b.classType] ?? ''}</small></span>
                <button class="primary-sm" disabled={busy !== null} onClick={() => make(b)}>{busy === b.id ? '計算中…' : '手持ちで再現'}</button>
              </div>
              <div class="loadout-row">
                {b.subclass ? <Icon def={manifest.items[b.subclass]} size={32} /> : null}
                {b.plugs.filter((h, i, a) => a.findIndex((x) => manifest.items[x]?.n === manifest.items[h]?.n) === i).map((h) => <Icon def={manifest.items[h]} size={26} />)}
                <span class="sep" />
                {b.exoticArmor[0] ? <Icon def={manifest.items[b.exoticArmor[0]]} size={32} /> : null}
                {b.exoticWeapon[0] ? <Icon def={manifest.items[b.exoticWeapon[0]]} size={32} /> : null}
              </div>
              <div class="tile-sub">
                {b.exoticArmor[0] ? `エキゾ: ${manifest.items[b.exoticArmor[0]]?.n}` : ''}
                {b.priority.length ? ` · 優先: ${b.priority.map((i) => STAT_NAMES[i]).join(' > ')}` : ''}
              </div>
              {b.note && <div class="tile-sub">{b.note}</div>}
              {b.source && <div class="tile-sub">出典: <a href={b.source.url} target="_blank" rel="noopener">{b.source.label}</a></div>}

              {plan && (
                <div class="plan">
                  {plan.warnings.map((w) => <div class="warn">⚠ {w}</div>)}
                  {plan.loadout && (
                    <>
                      {plan.loadout.subclass && <SubclassSummary plan={{ hash: plan.loadout.subclass.hash, plugs: Object.fromEntries(plan.loadout.subclass.plugs) }} manifest={manifest} size={22} />}
                      <div class="loadout-row">
                        {plan.loadout.itemIds.map((id) => { const it = profile.items.find((i) => i.id === id); return it ? <Icon def={it.def} size={36} /> : null; })}
                      </div>
                      {plan.result && <StatLine stats={plan.result.stats} mods={plan.result.mods} />}
                      <div class="row">
                        <button class="primary-sm" onClick={() => onEquip(plan.loadout)}>装備</button>
                        <button onClick={() => onSave(plan.loadout)}>保存</button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
