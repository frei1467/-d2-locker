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

// 対チャンピオンはフレーム(内在パーク)のサンドボックスパーク名で判定する(英語名で判定し、言語に依存しない)
const enPerks = await getJson(ROOT + meta.jsonWorldComponentContentPaths.en.DestinySandboxPerkDefinition);
const BREAKER_BY_PERK = {};
for (const [h, p] of Object.entries(enPerks)) {
  const n = p.displayProperties?.name ?? '';
  if (n.startsWith('[Shield-Piercing]')) BREAKER_BY_PERK[h] = 1;
  else if (n.startsWith('[Disruption]')) BREAKER_BY_PERK[h] = 2;
  else if (n.startsWith('[Stagger]')) BREAKER_BY_PERK[h] = 3;
}
const breakerOfPlug = (d) => (d?.perks ?? []).map((p) => BREAKER_BY_PERK[p.perkHash]).find(Boolean);

for (const lang of LANGS) {
  const paths = meta.jsonWorldComponentContentPaths[lang];
  const [items, sets, perks, plugSets, damageTypes, breakers] = await Promise.all([
    getJson(ROOT + paths.DestinyInventoryItemDefinition),
    getJson(ROOT + paths.DestinyEquipableItemSetDefinition).catch(() => ({})),
    getJson(ROOT + paths.DestinySandboxPerkDefinition),
    getJson(ROOT + paths.DestinyPlugSetDefinition),
    getJson(ROOT + paths.DestinyDamageTypeDefinition),
    getJson(ROOT + paths.DestinyBreakerTypeDefinition).catch(() => ({})),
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
        if (d.index) o.ix = d.index;  // 定義の追加順(大きいほど新しい版)
        if (d.iconWatermark) o.wm = d.iconWatermark.replace('/common/destiny2_content/icons/', '');
        // 武器自体の指定がなければ、フレーム(内在パーク)から判定
        let bk = d.breakerType || 0;
        if (!bk) {
          for (const e of d.sockets?.socketEntries ?? []) {
            const plug = items[e.singleInitialItemHash];
            if (plug?.plug?.plugCategoryIdentifier === 'intrinsics') { bk = breakerOfPlug(plug) || 0; if (bk) break; }
          }
        }
        if (bk) o.bk = bk;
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
      if (pc === 'intrinsics') { const bk = breakerOfPlug(d); if (bk) o.bk = bk; }
      const ec = d.plug?.energyCost?.energyCost;
      if (ec) o.ec = ec;
      if (d.displayProperties.description && (/^enhancements\./.test(pc) || /\.(supers|class_abilities|movement|melee|grenades|aspects|fragments|totems|trinkets)$/.test(pc))) {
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

  // チャンピオン対策の種類(enum値 → 名前・アイコン)
  const outBreakers = {};
  for (const b of Object.values(breakers)) {
    if (b.enumValue && b.displayProperties?.name) outBreakers[b.enumValue] = { n: b.displayProperties.name, i: b.displayProperties.icon ?? '' };
  }

  await writeFile(new URL(`${lang}.json`, OUT), JSON.stringify({ format: 8, version, lang, items: outItems, sets: outSets, damage: outDamage, breakers: outBreakers }));
  const armorOut = Object.values(outItems).filter((o) => o.y === 2);
  console.log(lang, Object.keys(outItems).length, 'items', Object.keys(outSets).length, 'sets',
    'armor', armorOut.length, 'armorWithSet', armorOut.filter((o) => o.set).length,
    'subclasses', Object.values(outItems).filter((o) => o.y === 16).length,
    'armorWithModSockets', armorOut.filter((o) => o.ms).length,
    'weaponsWithPerks', Object.values(outItems).filter((o) => o.pk).length,
    'weaponsWithBreaker', Object.values(outItems).filter((o) => o.bk).length, 'breakerTypes', JSON.stringify(Object.keys(breakers).length));
  if (lang === LANGS[0]) {
    const firstSet = Object.values(sets)[0];
    console.log('sample set keys', firstSet && Object.keys(firstSet), JSON.stringify(firstSet?.setItems?.slice?.(0, 2)));
    const sample = firstSet?.setItems?.[0] && items[firstSet.setItems[0]];
    console.log('sample set armor plug', JSON.stringify(sample?.plug?.plugCategoryIdentifier));
  }
}

await writeFile(new URL('version.json', OUT), JSON.stringify({ version, builtAt: new Date().toISOString() }));

// ---- おすすめビルド: 英語名をハッシュへ変換して public/manifest/builds.json に出す ----
{
  const enPaths = meta.jsonWorldComponentContentPaths.en;
  const [en, plugSets] = await Promise.all([
    getJson(ROOT + enPaths.DestinyInventoryItemDefinition),
    getJson(ROOT + enPaths.DestinyPlugSetDefinition),
  ]);
  const src = JSON.parse(await readFile(new URL('./builds.json', import.meta.url), 'utf8'));
  const CLASS = { titan: 0, hunter: 1, warlock: 2 };
  const SUBCLASS_NAME = {
    titan: { prismatic: 'Prismatic Titan', solar: 'Sunbreaker', void: 'Sentinel', arc: 'Striker', stasis: 'Behemoth', strand: 'Berserker' },
    hunter: { prismatic: 'Prismatic Hunter', solar: 'Gunslinger', void: 'Nightstalker', arc: 'Arcstrider', stasis: 'Revenant', strand: 'Threadrunner' },
    warlock: { prismatic: 'Prismatic Warlock', solar: 'Dawnblade', void: 'Voidwalker', arc: 'Stormcaller', stasis: 'Shadebinder', strand: 'Broodweaver' },
  };
  const STAT = { weapons: 0, health: 1, class: 2, grenade: 3, super: 4, melee: 5 };
  const all = Object.entries(en);
  const find = (pred) => all.filter(([, d]) => !d.redacted && pred(d)).map(([h]) => Number(h));
  const out = [];
  for (const b of src.builds) {
    const cls = CLASS[b.class];
    const unresolved = [];
    const subName = SUBCLASS_NAME[b.class]?.[b.subclass];
    const sub = find((d) => d.itemType === 16 && d.classType === cls && d.displayProperties?.name === subName)[0];
    if (!sub) unresolved.push(`subclass:${subName}`);
    // サブクラスのソケットに入れられるプラグの中から名前で探す
    const allowed = new Set();
    for (const e of (sub ? en[sub].sockets?.socketEntries : []) ?? []) {
      const ps = e.reusablePlugSetHash ?? e.randomizedPlugSetHash;
      for (const p of (ps ? plugSets[ps]?.reusablePlugItems ?? [] : [])) allowed.add(p.plugItemHash);
      for (const p of e.reusablePlugItems ?? []) allowed.add(p.plugItemHash);
    }
    const plugs = [];
    for (const n of b.plugs ?? []) {
      const hits = [...allowed].filter((h) => en[h]?.displayProperties?.name === n);
      if (hits.length) plugs.push(...hits); else unresolved.push(n);
    }
    const exoticArmor = b.exoticArmor ? find((d) => d.itemType === 2 && d.inventory?.tierType === 6 && d.classType === cls && d.displayProperties?.name === b.exoticArmor) : [];
    if (b.exoticArmor && !exoticArmor.length) unresolved.push(b.exoticArmor);
    const exoticWeapon = b.exoticWeapon ? find((d) => d.itemType === 3 && d.displayProperties?.name === b.exoticWeapon && d.collectibleHash) : [];
    if (b.exoticWeapon && !exoticWeapon.length) unresolved.push(b.exoticWeapon);
    out.push({
      id: b.id, title: b.title, classType: cls, note: b.note, source: b.source,
      subclass: sub, plugs, exoticArmor, exoticWeapon,
      priority: (b.stats ?? []).map((s) => STAT[s]).filter((x) => x !== undefined),
      unresolved,
    });
    console.log('build', b.id, unresolved.length ? `unresolved: ${unresolved.join(', ')}` : 'ok');
    for (const n of unresolved) console.log('  candidates', n, find((d) => d.displayProperties?.name === n).slice(0, 4).join(' | '));
  }
  await writeFile(new URL('builds.json', OUT), JSON.stringify({ format: 1, builds: out }));
}


// ---- 調査: 防具のソケット構成 ----
if (process.env.DEBUG_ARMOR) {
  const P = meta.jsonWorldComponentContentPaths;
  const [en, ps, ja] = await Promise.all([getJson(ROOT + P.en.DestinyInventoryItemDefinition), getJson(ROOT + P.en.DestinyPlugSetDefinition), getJson(ROOT + P.ja.DestinyInventoryItemDefinition)]);
  const dump = (h) => {
    const d = en[h];
    console.log('ARMOR', h, d.displayProperties.name, 'tier', d.inventory?.tierType);
    (d.sockets?.socketEntries ?? []).forEach((e, i) => {
      const set = e.reusablePlugSetHash ?? e.randomizedPlugSetHash;
      const opts = set ? (ps[set]?.reusablePlugItems ?? []).slice(0, 8).map((p) => `${en[p.plugItemHash]?.displayProperties?.name}/${ja[p.plugItemHash]?.displayProperties?.name}`) : [];
      const init = en[e.singleInitialItemHash];
      console.log('  S', i, init?.displayProperties?.name, init?.plug?.plugCategoryIdentifier, set ? 'set' : '', opts.join(', '));
    });
  };
  dump(3153400267);
  for (const n of ['Gunner', 'Paragon']) {
    const hit = Object.entries(en).filter(([, d]) => d.displayProperties?.name === n && d.plug).slice(0, 2);
    for (const [h, d] of hit) console.log('ARCH', n, h, d.plug.plugCategoryIdentifier, JSON.stringify(d.investmentStats), d.itemType);
  }
  const ex = en[3153400267];
  for (const i of [7, 8, 9]) {
    const e = ex.sockets.socketEntries[i]; const set = e.reusablePlugSetHash ?? e.randomizedPlugSetHash;
    const p = (ps[set]?.reusablePlugItems ?? []).slice(0, 3).map((x) => en[x.plugItemHash]);
    console.log('STATPLUG', i, p.map((d) => `${d?.plug?.plugCategoryIdentifier}:${JSON.stringify(d?.investmentStats)}`).join(' | '));
  }
  const exClass = Object.entries(en).find(([, d]) => d.displayProperties?.name === 'Stoicism' && d.itemType === 2);
  if (exClass) dump(exClass[0]);
}
