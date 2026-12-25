export type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;

export const INK = hex('#070a12');
export const BONE = hex('#efe6d8');
export const AMBER = hex('#ffb547');
export const ALARM = hex('#ff2e4c');
export const GOLD = hex('#ffd66b');

/** Blood from empty to full. The colour-blind set swaps violet→coral for blue→yellow. */
const BLOOD: Record<'normal' | 'safe', RGB[]> = {
  normal: [hex('#3a2f9e'), hex('#6a45b8'), hex('#c2508a'), hex('#ff6f52')],
  safe: [hex('#1f4fb8'), hex('#5b86c9'), hex('#c9b98a'), hex('#ffc21a')],
};
const PRESSURE: RGB[] = [hex('#26304a'), hex('#2f6f8f'), hex('#58c3a5'), hex('#f3f1b0'), hex('#ffffff')];
const HEAT: RGB[] = [hex('#2b4a78'), hex('#56607c'), hex('#c46a3a'), hex('#ffb03b'), hex('#fff2c9')];
const FLOW: RGB[] = [hex('#2a3146'), hex('#5d6c8f'), hex('#b9c4d8'), hex('#ffffff')];

export let mode: 'normal' | 'safe' = 'normal';
export const setPalette = (safe: boolean): void => void (mode = safe ? 'safe' : 'normal');

export function ramp(stops: RGB[], t: number): RGB {
  const x = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = stops[i]!;
  const b = stops[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
export const blood = (o2: number): RGB => ramp(BLOOD[mode], o2 / 0.19);
export const pressure = (mmHg: number): RGB => ramp(PRESSURE, mmHg / 150);
export const heat = (above: number): RGB => ramp(HEAT, (above + 0.5) / 2);
export const flowTint = (f: number): RGB => ramp(FLOW, Math.sqrt(Math.abs(f) / 12));
export const css = (c: RGB): string => `rgb(${c.map((x) => Math.round(x * 255)).join(' ')})`;
export const gradient = (kind: 'flow' | 'pressure' | 'oxygen' | 'heat'): string => {
  const s = kind === 'pressure' ? PRESSURE : kind === 'heat' ? HEAT : kind === 'oxygen' ? BLOOD[mode] : FLOW;
  return `linear-gradient(90deg, ${s.map(css).join(', ')})`;
};

/** A need that is met is calm, tight is amber, failing is red. Thresholds are shared with the UI. */
export const TIGHT = 0.85;
export const FAILING = 0.6;
export const state = (sat: number): 'ok' | 'tight' | 'fail' => (sat >= TIGHT ? 'ok' : sat >= FAILING ? 'tight' : 'fail');
export const ringColor = (sat: number): RGB => (sat >= TIGHT ? BONE : sat >= FAILING ? AMBER : ALARM);
