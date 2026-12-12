// Bungieのマニフェストから、このアプリが使う部分だけを抜き出した軽量版を作る。
// 使い方: BUNGIE_API_KEY=xxx node scripts/build-manifest.mjs [lang...]
// 出力: public/manifest/<lang>.json と public/manifest/version.json
import { mkdir, writeFile, readFile } from 'node:fs/promises';

const KEY = process.env.BUNGIE_API_KEY;
const LANGS = process.argv.slice(2).length ? process.argv.slice(2) : ['ja', 'en'];
const ROOT = 'https://www.bungie.net';
const OUT = new URL('../public/manifest/', import.meta.url);

// 化粧品など、検索や計算に不要なプラグは除外する
const SKIP_PC = /shader|skins|ornament|emote|transmat|ship|sparrow|ghost_projection|memento|tracker|crafting\.recipes|shared\.restriction|holofoil/i;

async function getJson(url) {
  const res = await fetch(url, { headers: KEY ? { 'X-API-Key': KEY } : {} });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

const meta = (await getJson(`${ROOT}/Platform/Destiny2/Manifest/`)).Response;
const version = meta.version;

let prev = null;
try { prev = JSON.parse(await readFile(new URL('version.json', OUT), 'utf8')); } catch {}
if (prev?.version === version && !process.env.FORCE) {
  console.log('manifest unchanged:', version);
  process.exit(0);
}

await mkdir(OUT, { recursive: true });

for (const lang of LANGS) {
  const paths = meta.jsonWorldComponentContentPaths[lang];
  const [items, sets, perks] = await Promise.all([
    getJson(ROOT + paths.DestinyInventoryItemDefinition),
    getJson(ROOT + paths.DestinyEquipableItemSetDefinition).catch(() => ({})),
    getJson(ROOT + paths.DestinySandboxPerkDefinition),
  ]);

  const outItems = {};
  for (const [hash, d] of Object.entries(items)) {
    if (d.redacted || !d.displayProperties?.name) continue;
    const isWeapon = d.itemType === 3;
    const isArmor = d.itemType === 2;
    const pc = d.plug?.plugCategoryIdentifier;
    if (!isWeapon && !isArmor && !pc) continue;
    if (pc && SKIP_PC.test(pc)) continue;
    const o = { n: d.displayProperties.name };
    if (d.displayProperties.icon) o.i = d.displayProperties.icon.replace('/common/destiny2_content/icons/', '');
    if (isWeapon || isArmor) {
      o.y = d.itemType;
      o.t = d.inventory?.tierType ?? 0;
      o.c = d.classType;
      o.b = d.inventory?.bucketTypeHash;
      o.tn = d.itemTypeDisplayName;
      const setHash = d.equippingBlock?.equipableItemSetHash;
      if (setHash) o.set = setHash;
    }
    if (pc) {
      o.pc = pc;
      const st = (d.investmentStats || []).filter((s) => !s.isConditionallyActive && s.value).map((s) => [s.statTypeHash, s.value]);
      if (st.length) o.s = st;
      if (d.displayProperties.description && /^(frames|barrels|magazines|origins|intrinsics|scopes|tubes|bowstrings|arrows|blades|guards|hafts|batteries|grips|stocks)/.test(pc)) {
        o.d = d.displayProperties.description;
      }
    }
    outItems[hash] = o;
  }

  const outSets = {};
  for (const [hash, s] of Object.entries(sets)) {
    if (!s.displayProperties?.name) continue;
    outSets[hash] = {
      n: s.displayProperties.name,
      p: (s.setPerks || []).map((p) => ({
        c: p.requiredSetCount,
        n: perks[p.sandboxPerkHash]?.displayProperties?.name ?? '',
        d: perks[p.sandboxPerkHash]?.displayProperties?.description ?? '',
      })),
    };
  }

  await writeFile(new URL(`${lang}.json`, OUT), JSON.stringify({ version, lang, items: outItems, sets: outSets }));
  console.log(lang, Object.keys(outItems).length, 'items', Object.keys(outSets).length, 'sets');
}

await writeFile(new URL('version.json', OUT), JSON.stringify({ version, builtAt: new Date().toISOString() }));
