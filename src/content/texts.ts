import type { Diagnosis } from '../sim/diagnose';
import type { FailCause, Group, Sensor } from '../sim/types';

/** Every sentence the diagnosis can say. `{o}` is the organ, `{v}` the vessel. */
export const CAUSE: Record<Diagnosis['cause'], string> = {
  fine: 'Everything gets what it needs.',
  'no-supply': 'No blood reaches {o} yet.',
  'no-return': 'Blood reaches {o} but has no way back to the heart.',
  narrow: '{V} is too narrow, so not enough blood gets through to {o}.',
  'too-open': 'Pressure is low. Wide vessels and open organs hold so much blood that too little is left to make pressure.',
  spent: 'Enough blood arrives at {o}, but its oxygen was already used.',
  limit: 'At this pressure {o} takes all it can. It needs more pressure or more capillaries.',
  hot: 'Heat builds up faster than the skin can remove it.',
  cold: 'The skin loses more heat to the cold than the muscles make.',
  'heart-max': 'The heart gives all it has. {O} can only get more if something else gets less.',
  lactate: 'Lactate piles up in {o} faster than the body can burn it.',
  fuel: 'The tank runs dry. Liver and gut need blood to top up the fuel.',
};
export const FAIL: Record<FailCause, { title: string; line: string }> = {
  pressure: { title: 'Fainted', line: 'Arterial pressure stayed too low.' },
  brain: { title: 'Fainted', line: 'The brain ran short of oxygen.' },
  heart: { title: 'Heart gave out', line: 'The heart muscle ran short of oxygen.' },
  heat: { title: 'Overheated', line: 'The core reached 40.5 °C.' },
};
export const GROUP_NAME: Record<Group, string> = { legs: 'Legs', arms: 'Arms', torso: 'Torso', gut: 'Gut', liver: 'Liver', skin: 'Skin' };
export const SENSOR: Record<Sensor, { name: string; unit: string; min: number; max: number; step: number; start: [number, number]; cmp: 'above' | 'below' }> = {
  oxygen: { name: 'oxygen in', unit: '%', min: 10, max: 100, step: 5, start: [80, 90], cmp: 'below' },
  pressure: { name: 'pressure', unit: 'mmHg', min: 40, max: 160, step: 5, start: [80, 95], cmp: 'below' },
  temp: { name: 'temperature', unit: '°C', min: 35.5, max: 40.4, step: 0.1, start: [38.5, 38.1], cmp: 'above' },
  heart: { name: 'heart rate', unit: 'bpm', min: 50, max: 185, step: 5, start: [140, 115], cmp: 'above' },
  lactate: { name: 'lactate', unit: 'mmol/L', min: 1, max: 20, step: 1, start: [8, 5], cmp: 'above' },
  phase: { name: 'event phase', unit: '', min: 1, max: 16, step: 1, start: [2, 1], cmp: 'above' },
};
export const MEDAL = ['No medal', 'Bronze', 'Silver', 'Gold', 'Elite'];
