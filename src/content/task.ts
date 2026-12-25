import { BODY } from '../sim/body';
import type { Task } from '../sim/evaluate';
import type { Body } from '../sim/types';
import { organSpecs, portsFor } from './anatomy';
import type { Level } from './levels';

/** What a level needs to become a simulation. `tune` applies training to the body. */
export function taskOf(l: Pick<Level, 'sport' | 'organs' | 'body' | 'ev' | 'goals' | 'valves' | 'slots' | 'limit'> & { meal?: number }, tune?: (b: Body) => Body): Task {
  const body: Body = { ...BODY, ...l.body };
  const organs = organSpecs(l.organs, l.sport);
  for (const o of organs) if (o.kind === 'gut' && l.meal) o.gmax *= l.meal;
  return {
    ports: portsFor(l.sport, l.organs), organs, body: tune ? tune(body) : body,
    ev: l.ev, goals: l.goals, valves: l.valves, slots: l.slots, limit: l.limit,
  };
}
