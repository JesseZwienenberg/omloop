import type { Pt } from '../sim/geom';
import type { Site } from './bodies';

/** What a well fed inside does for the whole body. */
export type Job = 'air' | 'sugar' | 'foresight' | 'thrift' | 'vessel' | 'energy';
export const JOBS: Record<Job, { per: string; short: (n: number) => string }> = {
  air: { per: 'Each part that is fed adds 2 air cells.', short: (n) => `${n * 2} extra air cells` },
  sugar: { per: 'Each part that is fed adds 1 sugar cell.', short: (n) => `${n} extra sugar cell${n === 1 ? '' : 's'}` },
  foresight: { per: 'Each part that is fed lets you see one day further ahead.', short: (n) => `sees ${n + 1} days ahead` },
  thrift: { per: 'Each part that is fed lets the whole body use 5% less.', short: (n) => `the body uses ${n * 5}% less` },
  vessel: { per: 'Each part that is fed brings 12 cm of vessel every morning.', short: (n) => `${n * 12} cm of vessel a day` },
  energy: { per: 'Each part that is fed earns 1 energy a day.', short: (n) => `${n} energy a day` },
};
export const jobOf = (id: string): Job => (id === 'heart0' ? 'air' : id === 'stomach' ? 'sugar' : id === 'brain' ? 'foresight' : id === 'liver' ? 'thrift' : id === 'gut' ? 'vessel' : 'energy');

const NAMES: Record<Job, string[]> = {
  air: ['Left chamber', 'Right chamber', 'Heart wall', 'Left valve', 'Right valve', 'Upper wall', 'Tip'],
  sugar: ['Left glands', 'Right glands', 'Lining', 'Left fold', 'Right fold', 'Entrance', 'Exit'],
  foresight: ['Memory', 'Sight', 'Speech', 'Balance', 'Touch', 'Planning', 'Dreams'],
  thrift: ['Left lobe', 'Right lobe', 'Middle lobe', 'Sugar store', 'Filter', 'Upper lobe', 'Lower lobe'],
  vessel: ['First bend', 'Second bend', 'Middle', 'Third bend', 'Fourth bend', 'Entrance', 'Exit'],
  energy: ['Left bundle', 'Right bundle', 'Core', 'Lower left', 'Lower right', 'Top bundle', 'Tendon'],
};
const SPOTS: Pt[] = [[-15, -12], [15, -7], [0, 5], [-17, 9], [17, 12], [1, -16], [-4, 21]];
/** Places inside an organ at each step of its growth. */
const COUNT = [0, 3, 5, 7];

/** The inside of an organ: where blood comes in, and the parts that want some. */
export function insideOf(id: string, site: Site | undefined, level: number): { air: Pt | null; sugar: Pt | null; sites: Site[] } {
  const job = jobOf(id);
  const only = job === 'sugar';
  const sweet = !only && (site?.sweet ?? 0) > 0;
  // every organ is a little different, but the same organ always looks the same
  let h = 7;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 9973;
  const side = h % 2 ? 1 : -1;
  const sites = SPOTS.slice(0, COUNT[level]).map(([x, y], i): Site => {
    const a = ((h * (i + 3)) % 360) * (Math.PI / 180);
    return { id: `p${i}`, name: side > 0 ? NAMES[job][i]! : NAMES[job][i]!.replace(/^(Left|Right)|(left|right)$/, (w) => ({ Left: 'Right', Right: 'Left', left: 'right', right: 'left' })[w]!), p: [side * x + Math.cos(a) * 1.6, y + Math.sin(a) * 1.6], group: site?.group ?? 'none', sweet: only ? 1 : sweet && i % 2 ? 0.5 : 0 };
  });
  return { air: only ? null : job === 'air' ? [7, -28] : [0, -33], sugar: only ? [0, -33] : sweet ? [0, 34] : null, sites };
}
