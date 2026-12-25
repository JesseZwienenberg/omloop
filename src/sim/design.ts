import { curve, pathLength, type Pt } from './geom';
import { Net } from './net';
import type { Body, OrganSpec, Plan, Rule, VesselSpec } from './types';

export type VesselKind = 'a' | 'v';

/** A vessel as drawn: two end nodes and the bends in between. Size and shape are the player's choice. */
export interface DVessel {
  id: string;
  a: string;
  b: string;
  kind: VesselKind;
  size: number;
  pts: Pt[];
}

/** Everything a player designs for one level. Plain data, so it can be saved, copied and undone. */
export interface Design {
  nodes: Record<string, Pt>;
  vessels: DVessel[];
  plan: Plan;
  rules: Rule[];
  next: number;
}

export type Ports = Record<string, Pt>;

export const emptyDesign = (): Design => ({ nodes: {}, vessels: [], plan: {}, rules: [], next: 1 });
export const cloneDesign = (d: Design): Design => JSON.parse(JSON.stringify(d)) as Design;

export const nodeAt = (d: Design, ports: Ports, name: string): Pt => ports[name] ?? d.nodes[name] ?? [0, 0];
export const controls = (d: Design, ports: Ports, v: DVessel): Pt[] => [nodeAt(d, ports, v.a), ...v.pts, nodeAt(d, ports, v.b)];
export const vesselCurve = (d: Design, ports: Ports, v: DVessel, step?: number): Pt[] => curve(controls(d, ports, v), step);

export function vesselSpecs(d: Design, ports: Ports): VesselSpec[] {
  return d.vessels.map((v) => ({
    id: v.id, from: v.a, to: v.b, size: v.size, length: Math.max(1, pathLength(vesselCurve(d, ports, v))),
  }));
}

export const compile = (d: Design, ports: Ports, organs: OrganSpec[], body: Body): Net =>
  new Net(vesselSpecs(d, ports), organs, body);

/** Neighbours of a node. */
export const touching = (d: Design, name: string): DVessel[] => d.vessels.filter((v) => v.a === name || v.b === name);

/**
 * Compact layout notation used by the bot, hints and tests:
 *   a: A > t(0,98) > legL.i      an artery through junction t
 *   v: legL.o > (−18,80) > V     a vein with one bend
 * A trailing `=6` sets the size.
 */
export function parseLayout(text: string, size = 5): Design {
  const d = emptyDesign();
  for (const raw of text.split(/[\n;]/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([av]):\s*(.+?)(?:\s*=\s*(\d))?$/.exec(line);
    if (!m) throw new Error('Bad layout line: ' + line);
    let from: string | null = null;
    let pts: Pt[] = [];
    for (const tok of m[2]!.split('>').map((x) => x.trim())) {
      const t = /^([\w.]*)(?:\(([-\d.]+),([-\d.]+)\))?$/.exec(tok);
      if (!t) throw new Error('Bad layout token: ' + tok);
      const at: Pt | null = t[2] !== undefined ? [Number(t[2]), Number(t[3])] : null;
      if (!t[1]) {
        pts.push(at!);
        continue;
      }
      if (at) d.nodes[t[1]] = at;
      if (from) d.vessels.push({ id: 'v' + d.next++, a: from, b: t[1], kind: m[1] as VesselKind, size: m[3] ? Number(m[3]) : size, pts });
      from = t[1];
      pts = [];
    }
  }
  return d;
}
