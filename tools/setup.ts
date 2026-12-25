/** How the bot plays each level: which reflexes it starts from and what "ignoring the lesson" means. */
import { LAYOUTS, layout } from '../src/content/layouts';
import type { Level } from '../src/content/levels';
import type { Design } from '../src/sim/design';
import type { ClimbOptions } from '../src/sim/optimizer';
import type { Rule } from '../src/sim/types';

const gutByLegs: Rule = { sensor: 'oxygen', organ: 'leg', cmp: 'below', value: 85, act: { kind: 'valve', group: 'gut', to: 0.1 }, until: 95 };
const skinByTemp: Rule = { sensor: 'temp', cmp: 'below', value: 38.4, act: { kind: 'valve', group: 'skin', to: 0.2 }, until: 38.8 };
export const RULES: Record<string, Rule[]> = {
  rally: [gutByLegs],
  'long-deuce': [gutByLegs, skinByTemp],
  'the-match': [gutByLegs, skinByTemp],
};

export interface Ignore {
  what: string;
  /** Change the starting design; return ties to restrict the search. */
  design: (l: Level) => { design: Design; ties: number[][] };
  opts?: Partial<ClimbOptions>;
}
const L = (id: string, name: string, drop?: (d: Design) => void): ReturnType<Ignore['design']> => {
  const x = layout(LAYOUTS[id]![name]!, 5);
  x.design.rules = structuredClone(RULES[id] ?? []);
  if (drop) drop(x.design);
  return x;
};
/** Remove organs from a layout by deleting the vessels that touch them. */
const without = (id: string, name: string, organs: string[]): ReturnType<Ignore['design']> => {
  const d = L(id, name).design;
  d.vessels = d.vessels.filter((v) => !organs.some((o) => v.a.startsWith(o + '.') || v.b.startsWith(o + '.')));
  return { design: d, ties: d.vessels.map((_, i) => [i]) };
};
const oneWidth = (id: string, name: string): ReturnType<Ignore['design']> => {
  const x = L(id, name);
  return { design: x.design, ties: [x.design.vessels.map((_, i) => i)] };
};

export const IGNORE: Record<string, Ignore> = {
  'two-legs': { what: 'trunk as narrow as its branches', design: () => oneWidth('two-legs', 'trunk') },
  uphill: { what: 'everything as wide as possible', design: () => { const x = L('uphill', 'split'); x.design.vessels.forEach((v) => (v.size = 9)); return x; }, opts: { sizes: false } },
  'long-walk': { what: 'no supply for brain and heart muscle', design: () => without('long-walk', 'trunk', ['brain', 'cor']) },
  'warm-up': { what: 'legs fully open from the start', design: () => L('warm-up', 'trunk'), opts: { valves: false } },
  overheating: { what: 'no skin', design: () => without('overheating', 'fresh', ['skinL', 'skinR']) },
  'second-hand': { what: 'skin fed with fresh blood', design: () => L('second-hand', 'fresh') },
  'five-k': { what: 'all valves open', design: () => L('five-k', 'second'), opts: { valves: false } },
  sprint: { what: 'no blood to the liver', design: () => without('sprint', 'trunk', ['liver']) },
  'after-lunch': { what: 'all valves open all the time', design: () => L('after-lunch', 'trunk'), opts: { valves: false } },
  rally: { what: 'a fixed plan, no reflexes', design: () => L('rally', 'trunk', (d) => (d.rules = [])) },
  'long-deuce': { what: 'a fixed plan, no reflexes', design: () => L('long-deuce', 'second', (d) => (d.rules = [])) },
  'the-match': { what: 'a fixed plan, no reflexes', design: () => L('the-match', 'second', (d) => (d.rules = [])) },
  'arms-first': { what: 'one width everywhere, as for a runner', design: () => oneWidth('arms-first', 'main') },
  'cold-water': { what: 'skin open in the water', design: () => L('cold-water', 'second'), opts: { valves: false } },
  'hold-breath': { what: 'brain on the thinnest vessels', design: () => L('hold-breath', 'main', (d) => d.vessels.forEach((v) => { if (/brain/.test(v.a + v.b)) v.size = 1; })), opts: { sizes: false } },
  'fifteen-hundred': { what: 'no blood to liver and gut', design: () => without('fifteen-hundred', 'main', ['liver', 'gut']) },
  sled: { what: 'everything wide', design: () => L('sled', 'main', (d) => d.vessels.forEach((v) => (v.size = 8))), opts: { sizes: false } },
  'full-body': { what: 'all valves open', design: () => L('full-body', 'main'), opts: { valves: false } },
  compromised: { what: 'no blood to the liver and idle arms', design: () => without('compromised', 'main', ['liver', 'armL', 'armR']) },
  hyrox: { what: 'all valves open', design: () => L('hyrox', 'second'), opts: { valves: false } },
};
export const startFor = L;
