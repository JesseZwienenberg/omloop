import type { Level } from '../content/levels';
import { taskOf } from '../content/task';
import { adaptation, train } from '../content/training';
import type { Result, Task } from '../sim/evaluate';
import type { Run } from '../sim/run';
import type { Body, EventSpec, Intensity, OrganKind } from '../sim/types';
import type { Targets } from './medals';

/** What the play screen needs, whichever mode it came from. */
export interface Challenge {
  key: string;
  mode: 'campaign' | 'endless' | 'daily' | 'sandbox';
  level: Level;
  title: string;
  targets: Targets | null;
  /** Active adaptations. */
  perks: string[];
  tune?: (b: Body) => Body;
  /** Budget for vessel volume in mL. */
  maxVol?: number;
  seed: (tries: number) => number;
  /** Shown on the main button of a completed run. */
  nextLabel: string;
  next: () => void;
  onResult?: (r: Result, run: Run) => void;
  /** Endless waves cannot be repeated after a failure. */
  oneShot?: boolean;
}

export function taskFor(c: Challenge): Task {
  const t = taskOf(c.level, (b) => {
    const x = train(b, c.perks);
    return c.tune ? c.tune(x) : x;
  });
  t.slots += c.level.slots > 0 ? c.perks.reduce((a, id) => a + (adaptation(id)?.slots ?? 0), 0) : 0;
  return t;
}

/** A state of the event the editor can preview. Random phases show their two faces. */
export interface PhaseView {
  id: string;
  name: string;
  int: Intensity;
  weight?: Intensity;
  need?: Partial<Record<OrganKind, number>>;
  skinTemp?: number;
  hard: number;
}
export function phaseViews(ev: EventSpec): PhaseView[] {
  const out: PhaseView[] = [];
  const load = (i: Intensity): number => (i.legs ?? 0) * 2.3 + (i.arms ?? 0) * 1.1 + (i.torso ?? 0) * 0.4;
  const seen = new Set<string>();
  for (const p of ev.phases) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const base = { id: p.id, weight: p.weight, need: p.need, skinTemp: p.skinTemp };
    if (p.random) {
      out.push({ ...base, name: 'Rally', int: p.random.hard, hard: load(p.random.hard) });
      out.push({ ...base, name: 'Between points', int: p.random.easy, hard: load(p.random.easy) });
    } else out.push({ ...base, name: ev.phases.filter((q) => q.id === p.id).length > 1 ? p.name.replace(/ \d+$/, 's') : p.name, int: p.int, hard: load(p.int) });
  }
  return out;
}
export const isRandom = (ev: EventSpec): boolean => ev.phases.some((p) => p.random);
