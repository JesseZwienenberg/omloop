import raw from '../content/medals.json';

export type Aim = 'time' | 'energy' | 'vol';
export const AIMS: Aim[] = ['time', 'energy', 'vol'];
export const AIM_NAME: Record<Aim, string> = { time: 'Time', energy: 'Energy', vol: 'Vessels' };
/** bronze, silver, gold, elite. A bronze of 0 means that finishing the level is enough. */
export type Targets = Record<Aim, number[]>;
const table = raw as unknown as Record<string, Targets>;

export const targetsOf = (id: string): Targets | null => table[id] ?? null;
export function medal(t: Targets | null, aim: Aim, value: number | undefined): number {
  if (!t || value === undefined) return 0;
  const [, s, g, e] = t[aim];
  const v = aim === 'energy' ? Math.round(value * 100) / 100 : Math.round(value);
  return v <= e! ? 4 : v <= g! ? 3 : v <= s! ? 2 : 1;
}
