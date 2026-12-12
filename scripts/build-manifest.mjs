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
  const [items, sets, perks, plugSets, damageTypes] = await Promise.all([
    getJson(ROOT + paths.DestinyInventoryItemDefinition),
    getJson(ROOT + paths.DestinyEquipableItemSetDefinition).catch(() => ({})),
    getJson(ROOT + paths.DestinySandboxPerkDefinition),
    getJson(ROOT + paths.DestinyPlugSetDefinition),
    getJson(ROOT + paths.DestinyDamageTypeDefinition),
  ]);
  const PERK_PC = /^(barrels|tubes|bowstrings|blades|scopes|hafts|magazines|magazines_gl|arrows|batteries|guards|grips|stocks|frames|origins)$/;
  const DUMMY_CAT = 3109687656;
  // 武器ソケットごとに出現しうるパークの一覧を作る
  const perkPools = (d) => {
    const cols = [];
    for (const e of d.sockets?.socketEntries ?? []) {
      const ps = e.randomizedPlugSetHash ?? e.reusablePlugSetHash;
      let hashes = ps ? (plugSets[ps]?.reusablePlugItems ?? []).map((p) => p.plugItemHash) : [];
      if (!hashes.length) hashes = (e.reusablePlugItems ?? []).map((p) => p.plugItemHash);
      if (!hashes.length && e.singleInitialItemHash) hashes = [e.singleInitialItemHash];
      hashes = [...new Set(hashes)].filter((h) => PERK_PC.test(items[h]?.plug?.plugCategoryIdentifier ?? ''));
      if (hashes.length) cols.push(hashes);
    }
    return cols;
  };

  const outItems = {};
  for (const [hash, d] of Object.entries(items)) {
    if (d.redacted || !d.displayProperties?.name) continue;
    const isWeapon = d.itemType === 3;
    const isArmor = d.itemType === 2;
    const isSubclass = d.itemType === 16;
    const pc = d.plug?.plugCategoryIdentifier;
    if (!isWeapon && !isArmor && !isSubclass && !pc) continue;
    if (!isWeapon && !isArmor && !isSubclass && SKIP_PC.test(pc)) continue;
    const o = { n: d.displayProperties.name };
    if (d.displayProperties.icon) o.i = d.displayProperties.icon.replace('/common/destiny2_content/icons/', '');
    if (isWeapon || isArmor) {
      o.y = d.itemType;
      o.t = d.inventory?.tierType ?? 0;
      o.c = d.classType;
      o.b = d.inventory?.bucketTypeHash;
      o.tn = d.itemTypeDisplayName;
      if (isWeapon) {
        if (d.defaultDamageTypeHash) o.dm = d.defaultDamageTypeHash;
        if (d.equippingBlock?.ammoType) o.am = d.equippingBlock.ammoType;
        if (d.collectibleHash) o.cl = 1;
        if (!(d.itemCategoryHashes ?? []).includes(DUMMY_CAT)) {
          const pk = perkPools(d);
          if (pk.length) o.pk = pk;
        }
      }
      const setHash = d.equippingBlock?.equipableItemSetHash;
      if (setHash) o.set = setHash;
      if (isArmor) {
        // MODソケット: [ソケット番号, 空のときのプラグ]
        const ms = [];
        (d.sockets?.socketEntries ?? []).forEach((e, i) => {
          const init = e.singleInitialItemHash;
          if (init && /^enhancements\./.test(items[init]?.plug?.plugCategoryIdentifier ?? '')) ms.push([i, init]);
        });
        if (ms.length) o.ms = ms;
      }
    }
    if (isSubclass) {
      o.y = 16;
      o.c = d.classType;
      o.b = d.inventory?.bucketTypeHash;
      if (d.talentGrid?.hudDamageType) o.dm = d.talentGrid.hudDamageType;
    }
    if (pc && !isWeapon && !isArmor && !isSubclass) {
      o.pc = pc;
      const ec = d.plug?.energyCost?.energyCost;
      if (ec) o.ec = ec;
      if (d.displayProperties.description && (/^enhancements\./.test(pc) || /\.(supers|class_abilities|movement|melee|grenades|aspects|fragments)$/.test(pc))) {
        o.d = d.displayProperties.description;
      }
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

  const outDamage = {};
  for (const [hash, t] of Object.entries(damageTypes)) {
    if (t.displayProperties?.name) outDamage[hash] = { n: t.displayProperties.name, i: t.displayProperties.icon ?? '' };
  }

  await writeFile(new URL(`${lang}.json`, OUT), JSON.stringify({ format: 4, version, lang, items: outItems, sets: outSets, damage: outDamage }));
  const armorOut = Object.values(outItems).filter((o) => o.y === 2);
  console.log(lang, Object.keys(outItems).length, 'items', Object.keys(outSets).length, 'sets',
    'armor', armorOut.length, 'armorWithSet', armorOut.filter((o) => o.set).length,
    'subclasses', Object.values(outItems).filter((o) => o.y === 16).length,
    'armorWithModSockets', armorOut.filter((o) => o.ms).length,
    'weaponsWithPerks', Object.values(outItems).filter((o) => o.pk).length);
  if (lang === LANGS[0]) {
    const firstSet = Object.values(sets)[0];
    console.log('sample set keys', firstSet && Object.keys(firstSet), JSON.stringify(firstSet?.setItems?.slice?.(0, 2)));
    const sample = firstSet?.setItems?.[0] && items[firstSet.setItems[0]];
    console.log('sample set armor plug', JSON.stringify(sample?.plug?.plugCategoryIdentifier));
  }
}

await writeFile(new URL('version.json', OUT), JSON.stringify({ version, builtAt: new Date().toISOString() }));
