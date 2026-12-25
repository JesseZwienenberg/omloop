import type { OrganPlace } from '../content/anatomy';
import { CAUSE, GROUP_NAME } from '../content/texts';
import type { Candidate, Diagnosis } from '../sim/diagnose';
import type { Design } from '../sim/design';
import type { Net } from '../sim/net';

const list = (xs: string[]): string => (xs.length < 2 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Merge "the left leg and the right leg" into "the legs". */
function pairs(ids: string[], places: OrganPlace[]): string[] {
  const names: string[] = [];
  const set = new Set(ids);
  const both = (l: string, r: string, n: string): void => {
    if (set.has(l) && set.has(r)) {
      set.delete(l);
      set.delete(r);
      names.push(n);
    }
  };
  both('legL', 'legR', 'both legs');
  both('armL', 'armR', 'both arms');
  both('skinL', 'skinR', 'the skin');
  for (const id of set) names.push(places.find((p) => p.id === id)?.name ?? id);
  return names;
}

/** Say in plain words which vessel this is: what it feeds, or where it comes back from. */
export function vesselName(d: Design, index: number, places: OrganPlace[], net: Net): string {
  const v = d.vessels[index];
  if (!v) return 'this vessel';
  const artery = v.kind === 'a';
  const f = net.f[index] ?? 0;
  const down = f >= 0 ? v.b : v.a;
  const up = f >= 0 ? v.a : v.b;
  const found = new Set<string>();
  const seen = new Set<string>();
  const walk = (n: string): void => {
    if (seen.has(n)) return;
    seen.add(n);
    const m = /^(.+)\.([io])$/.exec(n);
    if (m) {
      if ((m[2] === 'i') === artery) found.add(m[1]!);
      return;
    }
    d.vessels.forEach((w, i) => {
      if (i === index) return;
      const g = net.f[i] ?? 0;
      const from = g >= 0 ? w.a : w.b;
      const to = g >= 0 ? w.b : w.a;
      if (artery && from === n) walk(to);
      if (!artery && to === n) walk(from);
    });
  };
  if (!artery && down.endsWith('.i')) return `the vessel from ${list(pairs([up.split('.')[0]!], places))} to ${list(pairs([down.split('.')[0]!], places))}`;
  walk(artery ? down : up);
  const names = pairs([...found], places);
  if (!names.length) return artery ? 'this artery' : 'this vein';
  const what = names.length > 2 ? `${names.slice(0, 2).join(', ')} and more` : list(names);
  return artery ? (found.size > 1 ? `the shared vessel to ${what}` : `the artery to ${what}`) : found.size > 1 ? `the shared way back from ${what}` : `the way back from ${what}`;
}

export function sentence(g: Diagnosis, d: Design, places: OrganPlace[], net: Net): string {
  const o = places[g.organ]?.name ?? 'the body';
  const v = g.vessel >= 0 ? vesselName(d, g.vessel, places, net) : 'this vessel';
  return CAUSE[g.cause].replace('{o}', o).replace('{O}', cap(o)).replace('{v}', v).replace('{V}', cap(v));
}

/** The third hint: the change the bottleneck finder ranks first. */
export function concrete(c: Candidate, d: Design, places: OrganPlace[], net: Net): string {
  if (c.kind === 'valve') return `Try it: ${c.step > 0 ? 'open' : 'close'} the ${GROUP_NAME[c.group!].toLowerCase()} valve a little in this phase.`;
  return `Try it: make ${vesselName(d, c.index, places, net)} one size ${c.step > 0 ? 'wider' : 'narrower'}.`;
}
export { cap };
