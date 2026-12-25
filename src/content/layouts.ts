import { parseLayout, type Design } from '../sim/design';
import type { Sport } from '../sim/types';

/**
 * Sensible networks per level, in the notation of parseLayout. `$` expands to L and R and `~`
 * flips the x coordinate for the left side. The bot tunes their sizes; hints and tests reuse them.
 */
export function expand(text: string): { text: string; ties: number[][] } {
  const out: string[] = [];
  const ties: number[][] = [];
  let n = 0;
  const count = (line: string): number => line.split('>').filter((t) => /^\s*(?:[av]:\s*)?[A-Za-z]/.test(t)).length - 1;
  for (const raw of text.split(/[\n;]/)) {
    const line = raw.trim();
    if (!line) continue;
    const c = count(line);
    if (line.includes('$')) {
      out.push(line.replaceAll('$', 'L').replaceAll('~', '-'), line.replaceAll('$', 'R').replaceAll('~', ''));
      for (let i = 0; i < c; i++) ties.push([n + i, n + c + i]);
      n += 2 * c;
    } else {
      out.push(line);
      for (let i = 0; i < c; i++) ties.push([n + i]);
      n += c;
    }
  }
  return { text: out.join('\n'), ties };
}
export function layout(text: string, size = 5): { design: Design; ties: number[][] } {
  const e = expand(text);
  return { design: parseLayout(e.text, size), ties: e.ties };
}

const LEGS_A = 'a: A > (3,65) > t(-1,98); a: t > leg$.i;';
const LEGS_V = 'v: leg$.o > (~17,107) > m(-3,91); v: m > (-7,75) > V;';
const BRAIN = 'a: A > (11,46) > (9,30) > brain.i; v: brain.o > (-9,30) > (-11,46) > V;';
const COR = 'a: A > cor.i; v: cor.o > V;';
const GUT = 'a: t > (0,90) > gut.i; v: gut.o > (6,95) > m;';
const LIVER = 'a: t > (-4,85) > liver.i; v: liver.o > (-14,62) > V;';
const TORSO = 'a: A > torso.i; v: torso.o > (15,62) > (2,62) > V;';
const ARMS = 'a: A > (16,50) > armR.i; a: A > (0,60) > (-15,51) > armL.i; v: armR.o > (24,64) > (4,63) > V; v: armL.o > (-24,64) > V;';
const SWIM_ARMS =
  'a: A > (12,46) > s(9,36) > armR.i; a: s > (0,31) > (-11,33) > armL.i; v: armR.o > (17,24) > w(-6,29); v: armL.o > (-17,24) > w; v: w > (-13,44) > V;';
const SKIN_FRESH = 'a: t > (~8,104) > skin$.i; v: skin$.o > (~15,84) > V;';
const SECOND_HAND = 'a: A > (3,65) > t(-1,98); a: t > leg$.i; v: leg$.o > x$(~21,110); v: x$ > skin$.i; v: skin$.o > (~14,85) > m(-3,84); v: x$ > (~10,103) > m; v: m > (-7,70) > V;';
const NO_BYPASS = 'a: A > (3,65) > t(-1,98); a: t > leg$.i; v: leg$.o > skin$.i; v: skin$.o > (~14,85) > m(-3,84); v: m > (-7,70) > V;';

export const LAYOUTS: Record<string, Record<string, string>> = {
  'first-beat': { main: 'a: A > (4,85) > legR.i; v: legR.o > (15,96) > (-3,80) > V;' },
  'two-legs': { trunk: LEGS_A + LEGS_V, split: 'a: A > (2,85) > leg$.i; v: leg$.o > (~16,100) > V;' },
  uphill: { trunk: LEGS_A + LEGS_V, split: 'a: A > (2,85) > leg$.i; v: leg$.o > (~16,100) > V;' },
  'long-walk': { trunk: LEGS_A + LEGS_V + BRAIN + COR },
  'warm-up': { trunk: LEGS_A + LEGS_V + BRAIN },
  overheating: { fresh: LEGS_A + LEGS_V + BRAIN + SKIN_FRESH, second: SECOND_HAND + BRAIN },
  'second-hand': { second: SECOND_HAND + BRAIN, series: NO_BYPASS + BRAIN, fresh: LEGS_A + LEGS_V + BRAIN + SKIN_FRESH },
  'five-k': { second: SECOND_HAND + BRAIN + COR + GUT, fresh: LEGS_A + LEGS_V + BRAIN + COR + GUT + SKIN_FRESH },
  sprint: { trunk: LEGS_A + LEGS_V + BRAIN + COR + LIVER },
  'after-lunch': { trunk: LEGS_A + LEGS_V + BRAIN + GUT },
  rally: { trunk: LEGS_A + LEGS_V + BRAIN + GUT },
  'long-deuce': { second: SECOND_HAND + BRAIN + COR + GUT },
  'the-match': { second: SECOND_HAND + BRAIN + COR + GUT },
  'arms-first': { main: LEGS_A + LEGS_V + BRAIN + SWIM_ARMS },
  'cold-water': { second: SECOND_HAND + BRAIN + SWIM_ARMS },
  'hold-breath': { main: LEGS_A + LEGS_V + BRAIN + COR + SWIM_ARMS },
  'fifteen-hundred': { main: LEGS_A + LEGS_V + BRAIN + COR + LIVER + GUT + SWIM_ARMS + SKIN_FRESH },
  sled: { main: LEGS_A + LEGS_V + BRAIN + COR + TORSO },
  'full-body': { main: LEGS_A + LEGS_V + BRAIN + COR + TORSO + ARMS },
  compromised: { main: LEGS_A + LEGS_V + BRAIN + COR + LIVER + ARMS },
  hyrox: { second: SECOND_HAND + BRAIN + COR + LIVER + TORSO + ARMS },
};

/** A sensible network for any set of organs. Used by Endless, the daily generator and the sandbox. */
export function autoLayout(organs: readonly string[], sport: Sport, secondHand = true, size = 5): { design: Design; ties: number[][] } {
  const has = (o: string): boolean => organs.includes(o);
  const skin = has('skinL') && has('skinR');
  let t = skin && secondHand ? SECOND_HAND : LEGS_A + LEGS_V + (skin ? SKIN_FRESH : '');
  if (has('brain')) t += BRAIN;
  if (has('cor')) t += COR;
  if (has('gut')) t += GUT;
  if (has('liver')) t += LIVER;
  if (has('torso')) t += TORSO;
  if (has('armL')) t += sport === 'swim' ? SWIM_ARMS : ARMS;
  return layout(t, size);
}
