import type { SavedLoadout } from './types';

const LOADOUT_KEY = 'd2l.loadouts';
const TAG_KEY = 'd2l.tags';

export type Tag = 'keep' | 'junk';

export const loadouts = {
  all(): SavedLoadout[] {
    try { return JSON.parse(localStorage.getItem(LOADOUT_KEY) || '[]'); } catch { return []; }
  },
  save(list: SavedLoadout[]) { localStorage.setItem(LOADOUT_KEY, JSON.stringify(list)); },
};

export const tags = {
  all(): Record<string, Tag> {
    try { return JSON.parse(localStorage.getItem(TAG_KEY) || '{}'); } catch { return {}; }
  },
  set(id: string, tag: Tag | null) {
    const t = tags.all();
    if (tag) t[id] = tag; else delete t[id];
    localStorage.setItem(TAG_KEY, JSON.stringify(t));
  },
};

export function exportData(): string {
  return JSON.stringify({ app: 'd2-locker', version: 1, loadouts: loadouts.all(), tags: tags.all(), wishes: JSON.parse(localStorage.getItem('d2l.wishes') || '[]') }, null, 2);
}
export function importData(text: string) {
  const j = JSON.parse(text);
  if (j.app !== 'd2-locker') throw new Error('このアプリのデータではありません');
  if (Array.isArray(j.loadouts)) loadouts.save(j.loadouts);
  if (j.tags) localStorage.setItem(TAG_KEY, JSON.stringify(j.tags));
  if (Array.isArray(j.wishes)) localStorage.setItem('d2l.wishes', JSON.stringify(j.wishes));
}
