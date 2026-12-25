import type { World } from './days';
import { CAP, Network, type Line } from './network';
import { depthOf, gateOf, HEART, parentOf, PART_IDS, zone } from './places';
import { grip, spotOf, type Hint } from './view';

export interface Advice extends Hint {
  text: string;
  /** The way there leads out of this zone. */
  out?: boolean;
  /** The line should get thinner instead of thicker. */
  thin?: boolean;
  /** Only energy helps. */
  grow?: boolean;
}
const low = (s: string): string => s[0]!.toLowerCase() + s.slice(1);
/** "the left leg", "the thigh in the right leg". */
export const nameOf = (id: string): string => (id === 'body' ? 'the whole body' : depthOf(id) === 1 ? `the ${low(zone(id).name)}` : `the ${low(placeName(id))}`);
const placeName = (id: string): string => zone(parentOf(id)).places.find((p) => p.id === id)!.name;

/** How to get from the zone you look at to another one: one step down, or first back out. */
function way(focus: string, to: string): Pick<Advice, 'tap' | 'out'> & { say: string } {
  if (focus !== 'body' && !to.startsWith(focus + '.')) return { out: true, say: 'Go back out first.' };
  const depth = depthOf(focus) + 1;
  const step = to.split('.').slice(0, depth).join('.');
  return { tap: spotOf(step), say: `Tap ${nameOf(step)} to go in.` };
}

function thinner(w: World): Advice {
  const l = w.net.spare();
  if (!l) return w.day ? { text: 'There is no vessel left. Buy more with energy, or let places share a line.', grow: true } : { text: 'There is no vessel left. Remove a detour, or let two places share a line.' };
  if (l.zone === w.focus) return { text: 'You need vessel back. This line is thicker than it has to be: tap it and press −.', line: l, thin: true };
  const go = way(w.focus, l.zone);
  return { text: `You need vessel back. A line in ${nameOf(l.zone)} is thicker than it has to be. ${go.say}`, ...go };
}

/** The one thing that would help most right now, worked out from the network as it is. */
export function advise(w: World): Advice | null {
  const { net, focus } = w;
  if (w.left < 0) return thinner(w);
  const zones = net.zones();
  // stay where the player is, if there is something to do here
  const order = [...zones].sort((a, b) => (a === focus ? -1 : b === focus ? 1 : 0));
  for (const z of order) {
    const Z = zone(z);
    if (net.ok(z)) continue;
    const mine = net.lines.filter((l) => l.zone === z);
    const seen = new Set([gateOf(z)]);
    for (let more = true; more; ) {
      more = false;
      for (const l of mine)
        if (seen.has(l.a) !== seen.has(l.b)) {
          seen.add(l.a).add(l.b);
          more = true;
        }
    }
    const loose = Z.places.find((p) => !seen.has(p.id));
    if (!loose) continue;
    if (focus !== z) {
      const go = way(focus, z);
      return { text: `${cap(nameOf(z))} ${mine.length ? 'is not finished inside' : 'has no lines inside yet'}. ${go.say}`, ...go };
    }
    const what = `the ${low(loose.name)}`;
    if (!mine.length) return { text: net.free === z ? `Blood comes in at the pulsing dot. Draw a line from there to ${what}.` : `Draw a line from the dot at the ${z === 'head' ? 'neck' : 'top'} to ${what}.`, from: Z.gate, to: loose.p };
    const near = [...mine].sort((a, b) => away(grip(a, w), loose.p) - away(grip(b, w), loose.p))[0]!;
    return { text: `Now ${what}. Start on a line you already have: that makes a junction, and both share the blood.`, from: grip(near, w), to: loose.p };
  }
  for (const p of PART_IDS) {
    if (!net.parts.includes(p) || net.linked.has(p)) continue;
    if (focus !== 'body') return { text: `Inside, all is ready. Go back out to connect ${nameOf(p)} to the heart.`, out: true };
    return { text: `Draw a line from the heart to the dot at ${nameOf(p)}.`, from: HEART, to: zone(p).gate };
  }
  if ([...net.short.values()].includes('heart')) return { text: `The heart gives all it has: ${w.heart}. It needs to grow stronger, and that takes energy.`, grow: true };
  const jam = net.lines.filter((l) => net.jams.has(l.id));
  const l = jam.find((q) => q.zone === focus) ?? jam.sort((a, b) => depthOf(a.zone) - depthOf(b.zone))[0];
  return l ? thicken(w, l) : null;
}
function thicken(w: World, l: Line): Advice {
  if (l.zone !== w.focus) {
    const go = way(w.focus, l.zone);
    return { text: `A line in ${nameOf(l.zone)} is too thin. ${go.say}`, ...go };
  }
  if (l.size >= w.max) return { text: 'This line is as thick as it gets. Draw a second line beside it, or grow thicker lines with energy.', line: l };
  if (Network.length(l) > w.left) return thinner(w);
  return { text: `The orange line is full: it carries ${CAP[l.size]}, and more is needed behind it. Tap it to make it thicker.`, line: l };
}
const cap = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
const away = (a: readonly [number, number], b: readonly [number, number]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
