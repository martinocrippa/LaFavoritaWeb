// The single local save (master spec §4.3, §17.3): one slot in the browser storage, no profiles.
// Saved after every change of progress, never during a race. Storage may be missing or full
// (private browsing, kiosk): then the game goes on and simply forgets at the next start.

import { parseSave, type SaveData } from './progress.ts';

const KEY = 'lafavorita.save';

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadSave(): SaveData {
  try {
    return parseSave(storage()?.getItem(KEY) ?? null);
  } catch {
    return parseSave(null);
  }
}

export function writeSave(save: SaveData): boolean {
  try {
    const s = storage();
    if (!s) return false;
    s.setItem(KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}
