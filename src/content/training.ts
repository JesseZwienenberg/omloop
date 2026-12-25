import type { Body } from '../sim/types';

export interface Adaptation {
  id: string;
  name: string;
  gain: string;
  price: string;
  cost: number;
  /** Extra nerve rule slots. */
  slots?: number;
  apply: (b: Body) => void;
}

/** Real training effects. Each one helps and costs something, so a loadout is a choice. */
export const ADAPTATIONS: Adaptation[] = [
  { id: 'stroke', name: 'Bigger stroke', gain: 'Every heartbeat pumps 10% more', price: 'The heart muscle needs 35% more oxygen', cost: 3, apply: (b) => { b.stroke *= 1.1; b.heartO2 *= 1.35; } },
  { id: 'plasma', name: 'More plasma', gain: '0.3 L extra blood for pressure', price: 'Thinner blood carries 4% less oxygen', cost: 2, apply: (b) => { b.blood += 0.3; b.o2 *= 0.96; } },
  { id: 'capillaries', name: 'Dense capillaries', gain: 'Organs take 6% more oxygen from the blood', price: 'Open organs hold 30% more blood', cost: 3, apply: (b) => { b.extraction += 0.06; b.bedVolume *= 1.3; } },
  { id: 'shuttle', name: 'Lactate shuttle', gain: 'Lactate burns 60% faster', price: 'Top heart rate drops by 5', cost: 2, apply: (b) => { b.lactateUse *= 1.6; b.hrMax -= 5; } },
  { id: 'heat', name: 'Heat adaptation', gain: 'Skin cools 30% better', price: '0.1 L of blood goes to sweat', cost: 2, apply: (b) => { b.cooling *= 1.3; b.blood -= 0.1; } },
  { id: 'walls', name: 'Strong walls', gain: 'Vessels hold 18% less blood', price: 'Stiffer vessels pass 6% less flow', cost: 3, apply: (b) => { b.wallVolume *= 0.82; b.wallConductance *= 0.94; } },
  { id: 'nerve', name: 'Extra nerve', gain: 'One more reflex slot', price: 'Takes a place in your loadout', cost: 2, slots: 1, apply: () => {} },
];
export const adaptation = (id: string): Adaptation | undefined => ADAPTATIONS.find((a) => a.id === id);

/** Three can be active at once; a fourth place opens after the Swimming chapter. */
export const loadoutSize = (levelsDone: number): number => (levelsDone >= 17 ? 4 : 3);

export function train(body: Body, ids: readonly string[]): Body {
  const b = { ...body };
  for (const id of ids) adaptation(id)?.apply(b);
  return b;
}
