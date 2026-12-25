import type { Design } from '../sim/design';
import type { Rule } from '../sim/types';
import type { WorldSave } from '../world/days';

export const SAVE_VERSION = 2;
const KEY = 'omloop.save';

export interface Attempt {
  /** Event seconds, kJ and mL. */
  time: number;
  energy: number;
  vol: number;
  trained: boolean;
  at: number;
  code: string;
  /** Progress at equal steps of real time, for the ghost. */
  trace?: number[];
}
export interface Best {
  time?: number;
  energy?: number;
  vol?: number;
}
export interface LevelSave {
  slots: (Design | null)[];
  slot: number;
  done: boolean;
  natural: Best;
  trained: Best;
  attempts: Attempt[];
  seen?: boolean;
  /** The lesson was asked for again (true) or skipped (false). Left out: shown until the level is done with it. */
  guide?: boolean;
  /** The level was finished with the lesson. Levels finished before there were lessons still get theirs. */
  taught?: boolean;
  tries: number;
}
export interface EndlessRun {
  seed: number;
  wave: number;
  score: number;
  budget: number;
  perks: string[];
  design: Design;
  offer: string[] | null;
  over: boolean;
}
export interface Settings {
  sound: boolean;
  ambient: boolean;
  haptics: boolean;
  palette: boolean;
  calm: boolean;
  large: boolean;
  autoReturn: boolean;
  speed: number;
}
export interface Save {
  version: number;
  levels: Record<string, LevelSave>;
  points: number;
  owned: string[];
  loadout: string[];
  codex: string[];
  codexNew: string[];
  endless: { best: number; bestWave: number; run: EndlessRun | null };
  daily: Record<string, { done: boolean; time?: number; medal?: number }>;
  sandbox: { config: string | null };
  /** The big body. Left out until it is played. */
  world?: WorldSave;
  settings: Settings;
}

export const freshLevel = (): LevelSave => ({ slots: [null, null, null], slot: 0, done: false, natural: {}, trained: {}, attempts: [], tries: 0 });
export const freshSave = (): Save => ({
  version: SAVE_VERSION, levels: {}, points: 0, owned: [], loadout: [], codex: [], codexNew: [],
  endless: { best: 0, bestWave: 0, run: null }, daily: {}, sandbox: { config: null },
  settings: { sound: true, ambient: true, haptics: true, palette: false, calm: false, large: false, autoReturn: true, speed: 1 },
});

/** Bring any older save up to date. Unknown fields are kept out, missing ones get defaults. */
export function migrate(raw: unknown): Save | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<Save> & { version?: number };
  if (typeof o.version !== 'number' || o.version > SAVE_VERSION || o.version < 1) return null;
  const base = freshSave();
  const out: Save = {
    ...base, ...o, version: SAVE_VERSION,
    settings: { ...base.settings, ...(o.settings ?? {}) },
    endless: { ...base.endless, ...(o.endless ?? {}) },
    sandbox: { ...base.sandbox, ...(o.sandbox ?? {}) },
  };
  out.levels = {};
  for (const [id, l] of Object.entries(o.levels ?? {})) {
    const f = { ...freshLevel(), ...(l as Partial<LevelSave>) };
    f.slots = Array.from({ length: 3 }, (_, i) => (validDesign(f.slots?.[i]) ? f.slots[i]! : null));
    f.slot = Math.min(2, Math.max(0, f.slot | 0));
    out.levels[id] = f;
  }
  return out;
}
function validDesign(d: unknown): d is Design {
  const x = d as Design | null;
  return !!x && typeof x.nodes === 'object' && Array.isArray(x.vessels) && Array.isArray(x.rules as Rule[]) && typeof x.plan === 'object';
}

/** The one place that touches storage. Writes are grouped, and flushed when the app is hidden. */
export class Store {
  data: Save;
  private timer = 0;
  broken = false;

  constructor() {
    let s: Save | null = null;
    try {
      const text = localStorage.getItem(KEY) ?? localStorage.getItem(KEY + '.bak');
      if (text) s = migrate(JSON.parse(text));
    } catch {
      this.broken = true;
    }
    this.data = s ?? freshSave();
    addEventListener('pagehide', () => this.flush());
    document.addEventListener('visibilitychange', () => document.hidden && this.flush());
    void navigator.storage?.persist?.().catch(() => false);
  }
  level(id: string): LevelSave {
    return (this.data.levels[id] ??= freshLevel());
  }
  save(): void {
    if (!this.timer) this.timer = window.setTimeout(() => this.flush(), 350);
  }
  flush(): void {
    clearTimeout(this.timer);
    this.timer = 0;
    try {
      const text = JSON.stringify(this.data);
      localStorage.setItem(KEY, text);
    } catch {
      // storage full: drop the oldest ghosts first, they are the only large part
      for (const l of Object.values(this.data.levels)) l.attempts.forEach((a, i) => i < l.attempts.length - 3 && delete a.trace);
      try {
        localStorage.setItem(KEY, JSON.stringify(this.data));
      } catch {
        this.broken = true;
      }
    }
  }
  exportText(): string {
    return JSON.stringify({ app: 'omloop', ...this.data });
  }
  importText(text: string): boolean {
    try {
      const o = JSON.parse(text) as Record<string, unknown>;
      if (o.app !== 'omloop') return false;
      delete o.app;
      const s = migrate(o);
      if (!s) return false;
      try {
        localStorage.setItem(KEY + '.bak', JSON.stringify(this.data));
      } catch { /* no room for a backup */ }
      this.data = s;
      this.flush();
      return true;
    } catch {
      return false;
    }
  }
  reset(): void {
    this.data = { ...freshSave(), settings: this.data.settings };
    this.flush();
  }
}
