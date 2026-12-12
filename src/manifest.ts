import { get, set } from 'idb-keyval';
import type { Manifest } from './types';

/** 軽量マニフェストの形式。項目を増やしたら上げてキャッシュを無効にする */
const FORMAT = 6;

/** 軽量マニフェストを読み込む。バージョンが同じならIndexedDBのキャッシュを使う。 */
export async function loadManifest(lang = 'ja'): Promise<Manifest> {
  const base = import.meta.env.BASE_URL + 'manifest/';
  let version: string | undefined;
  try {
    version = (await (await fetch(base + 'version.json', { cache: 'no-cache' })).json()).version;
  } catch { /* オフライン時はキャッシュを使う */ }
  const cached = await get<Manifest & { format?: number }>(`manifest.${lang}`);
  if (cached && cached.format === FORMAT && (!version || cached.version === version)) return cached;
  const res = await fetch(base + `${lang}.json?f=${FORMAT}&v=${encodeURIComponent(version ?? '')}`);
  if (!res.ok) {
    if (cached) return cached;
    throw new Error('アイテム定義を読み込めませんでした');
  }
  const m = (await res.json()) as Manifest;
  await set(`manifest.${lang}`, m);
  return m;
}
