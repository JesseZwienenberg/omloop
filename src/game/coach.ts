import type { Design, DVessel, VesselKind } from '../sim/design';
import type { Pt } from '../sim/geom';

/** Everything a lesson may look at to decide what to say next. */
export interface Situation {
  design: Design;
  /** Per organ of the level, in the order of the level. */
  organs: string[];
  fed: boolean[];
  drained: boolean[];
  /** Share of its need each organ gets, 0..1. */
  sat: number[];
  /** What a run with this network would give. Null while it is not known yet. */
  forecast: { completed: boolean; time: number } | null;
  /** The single change that helps most, null when none does. */
  best: { vessel: string; step: 1 | -1; name: string } | null;
  /** Steps the player has read and closed. */
  read: ReadonlySet<string>;
  limit: number;
}

/** What to light up. The scene and the screen take care of how. */
export interface Aim {
  /** Vessel or organ. */
  spot?: string;
  dots?: string[];
  /** A dotted line to trace. */
  trace?: { pts: Pt[]; kind: VesselKind };
  /** The suggested way back of this organ, as a dotted line. */
  wayBack?: string;
  ui?: 'start' | 'blood';
}
export interface Step {
  id: string;
  title: string;
  text: string | ((s: Situation) => string);
  done: (s: Situation) => boolean;
  aim?: (s: Situation) => Aim;
  /** The step is closed by reading it. */
  button?: string;
  /** The button shows this network first, and puts the old one back afterwards. */
  demo?: { change: (d: Design) => void; title: string; text: string; back: string };
}
export interface Lesson {
  steps: Step[];
  /** Shown while the athlete is on the way. */
  run: string;
  /** Start with the network of this level. */
  carry?: string;
  /** Let the player draw every way back by hand. */
  byHand?: boolean;
  /** Not explained yet, so not shown yet. */
  hide: { lenses?: boolean; blood?: boolean; vitals?: boolean; facts?: boolean; scores?: boolean };
}

/**
 * The lesson has no memory of where it was: the current step is the first one that is not true yet.
 * So undo, detours and another order than ours all end up at the right sentence.
 */
export const stepOf = (l: Lesson, s: Situation): number => {
  const i = l.steps.findIndex((x) => !x.done(s));
  return i < 0 ? l.steps.length - 1 : i;
};

const isOrgan = (n: string): boolean => n.includes('.');

/** The stretch at the heart that carries the blood of more than one organ, if there is one. */
export function trunk(d: Design, kind: VesselKind): DVessel | null {
  const heart = kind === 'a' ? 'A' : 'V';
  return d.vessels.find((v) => v.kind === kind && (v.a === heart ? !isOrgan(v.b) && v.b !== 'V' : v.b === heart && !isOrgan(v.a))) ?? null;
}
/** The widest vessel of this kind that ends at one of these organs. */
export const branchSize = (d: Design, kind: VesselKind, organs: string[]): number =>
  Math.max(0, ...d.vessels.filter((v) => v.kind === kind && organs.some((o) => v.a.startsWith(o + '.') || v.b.startsWith(o + '.'))).map((v) => v.size));
/** All vessels that end at an organ. */
export const vesselsOf = (d: Design, organ: string): DVessel[] => d.vessels.filter((v) => v.a.startsWith(organ + '.') || v.b.startsWith(organ + '.'));
