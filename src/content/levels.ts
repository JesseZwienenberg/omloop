import type { Body, EventSpec, Group, OrganKind, Phase, Sport } from '../sim/types';

/** Events, names and texts all live here. Rename anything freely: ids are what the save file uses. */
export interface Goal {
  organ: OrganKind;
  /** Average share of its need that must be met over the whole event, 0..1. */
  min: number;
  text: string;
}
export interface Level {
  id: string;
  n: number;
  chapter: number;
  name: string;
  isEvent: boolean;
  sport: Sport;
  organs: string[];
  body: Partial<Body>;
  ev: EventSpec;
  /** One or two sentences, shown once before drawing. */
  intro: string;
  /** Shown when the level is won. */
  learned: string;
  hint: string;
  goals: Goal[];
  /** Valve groups the player may set. Empty: no phase plan yet. */
  valves: Group[];
  /** Number of nerve rule slots. */
  slots: number;
  /** Time limit in event seconds: finishing within it completes the level (bronze). */
  limit: number;
  points: number;
  /** After a meal the gut opens this much wider. */
  meal: number;
}
export interface Chapter {
  name: string;
  line: string;
}

export const CHAPTERS: Chapter[] = [
  { name: 'Walking', line: 'Lay the first roads' },
  { name: 'Running', line: 'Pressure, heat and pace' },
  { name: 'Padel', line: 'Nothing goes to plan' },
  { name: 'Swimming', line: 'Breath and cold water' },
  { name: 'Hyrox', line: 'All of it at once' },
];

const phase = (id: string, name: string, work: number, legs: number, more: Partial<Phase> = {}): Phase => ({
  id, name, work, int: { legs }, ...more,
});
const LEGS = ['legL', 'legR'];
const SKIN = ['skinL', 'skinR'];

type Draft = Omit<Level, 'n' | 'isEvent' | 'goals' | 'valves' | 'slots' | 'body' | 'points' | 'meal'> &
  Partial<Pick<Level, 'isEvent' | 'goals' | 'valves' | 'slots' | 'body' | 'points' | 'meal'>>;

const DRAFTS: Draft[] = [
  {
    id: 'first-beat', chapter: 0, name: 'First Beat', sport: 'walk', organs: ['legR'],
    ev: { timeScale: 12, phases: [phase('walk', 'Walk', 200, 0.5)] },
    intro: 'Draw from the glowing dot at the heart to the leg.',
    learned: 'Blood goes out bright and comes back dark. Every road needs a way home.',
    hint: 'Put your finger on the glowing dot and draw to the ring on the leg.',
    limit: 420,
  },
  {
    id: 'two-legs', chapter: 0, name: 'Two Legs', sport: 'walk', organs: LEGS,
    body: { fixed: 3.05 },
    ev: { timeScale: 14, phases: [phase('walk', 'Brisk walk', 400, 1.45)] },
    intro: 'Two legs can share one vessel from the heart. Start a line on a vessel to split it, and tap a vessel to change its width.',
    learned: 'A vessel that feeds two legs carries twice the blood, so it needs more room than the vessel to one leg.',
    hint: 'The stretch both legs share has to carry double.',
    limit: 960,
  },
  {
    id: 'uphill', chapter: 0, name: 'Uphill', sport: 'walk', organs: LEGS,
    body: { fixed: 3.15 },
    ev: { timeScale: 14, phases: [phase('climb', 'Climb', 480, 1.4)] },
    intro: 'One size up doubles the flow, but the vessel holds more blood. Blood in vessels makes no pressure.',
    learned: 'Wide vessels swallow the blood that makes pressure. The best width sits in between.',
    hint: 'Watch the blood bar: the pale part is all that is left to make pressure.',
    limit: 900,
  },
  {
    id: 'long-walk', chapter: 0, name: 'The Long Walk', isEvent: true, sport: 'walk', organs: ['brain', 'cor', ...LEGS],
    body: { fixed: 2.9 },
    ev: { timeScale: 20, phases: [phase('flat', 'Flat road', 380, 0.7), phase('hill', 'Hill', 360, 1.3), phase('home', 'Way home', 260, 0.8)] },
    intro: 'The brain and the heart muscle need their own supply. Without it, the walk ends early.',
    learned: 'Small organs need little blood, but they need it every second.',
    hint: 'Thin vessels are enough for the brain and the heart muscle.',
    limit: 1500, points: 2,
  },
  {
    id: 'warm-up', chapter: 1, name: 'Warm-Up', sport: 'run', organs: ['brain', ...LEGS], valves: ['legs'],
    body: { fixed: 2.6, hrTau: 26, hrMin: 40 },
    ev: {
      timeScale: 6,
      phases: [phase('gun', 'First steps', 70, 1.6, { ramp: 0.3 }), phase('pace', 'Pace', 180, 1.6), phase('kick', 'Kick', 50, 1.8)],
    },
    intro: 'The gun goes and the legs open all at once. Set the leg valves per phase so the heart can catch up.',
    learned: 'The heart needs seconds to speed up. Opening slowly keeps the pressure alive.',
    hint: 'Close the leg valves a little in the first phase only.',
    limit: 860,
  },
  {
    id: 'overheating', chapter: 1, name: 'Overheating', sport: 'run', organs: ['brain', ...LEGS, ...SKIN], valves: ['legs', 'skin'],
    body: { startTemp: 37.6 },
    ev: { timeScale: 26, phases: [phase('easy', 'Easy', 400, 0.7), phase('tempo', 'Tempo', 1200, 1.35)] },
    intro: 'Working muscles make heat, and heat can only leave through the skin.',
    learned: 'Blood is also the cooling water. Skin takes blood away from the legs, but without it you boil.',
    hint: 'Bring some blood to the skin on the hips.',
    limit: 2700,
  },
  {
    id: 'second-hand', chapter: 1, name: 'Second-Hand Blood', sport: 'run', organs: ['brain', ...LEGS, ...SKIN], valves: ['legs', 'skin'],
    body: { fixed: 2.85, startTemp: 37.2, skinTemp: 32 },
    ev: { timeScale: 26, phases: [phase('run', 'Hot run', 1400, 1.35)] },
    intro: 'Skin needs warm blood, not fresh blood. Vessels coming back from a leg may pass through the skin first.',
    learned: 'The same litre worked twice. A bypass next to the skin keeps the way back wide enough.',
    hint: 'Draw from the leg’s outlet to the skin’s inlet, then add a second way back beside it.',
    limit: 2900,
  },
  {
    id: 'five-k', chapter: 1, name: '5K', isEvent: true, sport: 'run',
    organs: ['brain', 'cor', 'gut', ...LEGS, ...SKIN], valves: ['legs', 'gut', 'skin'],
    ev: {
      timeScale: 20,
      phases: [phase('start', 'Start', 200, 1.25, { ramp: 1.5 }), phase('middle', 'Middle', 850, 1.2), phase('finish', 'Finish', 250, 1.45)],
    },
    intro: 'Five kilometres. Balance legs, skin and gut, and keep something for the finish.',
    learned: 'Endurance is a balance: every litre goes to the place that needs it most.',
    hint: 'The gut can wait half an hour. Close its valve.',
    limit: 2700, points: 3,
  },
  {
    id: 'sprint', chapter: 1, name: 'Sprint', isEvent: true, sport: 'run', organs: ['brain', 'cor', 'liver', ...LEGS], valves: ['legs', 'liver'],
    body: { startLactate: 5, startLegLactate: 6 },
    ev: {
      timeScale: 4,
      phases: [phase('build', 'Build up', 60, 0.8, { timed: true }), phase('r1', 'First 400 m', 75, 2, { ramp: 1 }), phase('float', 'Float', 50, 0.45, { timed: true }), phase('r2', 'Second 400 m', 75, 2.1, { ramp: 1 })],
    },
    intro: 'Two laps far beyond what oxygen can cover. Lactate builds up, and the heart and liver burn it as fuel.',
    learned: 'Lactate is fuel in the wrong place. Give the heart and liver enough blood to use it.',
    hint: 'Use the float to flush the legs. A wider supply to the heart muscle clears more lactate.',
    limit: 520, points: 3,
  },
  {
    id: 'after-lunch', chapter: 2, name: 'After Lunch', sport: 'padel', organs: ['brain', 'gut', ...LEGS], valves: ['legs', 'gut'],
    meal: 2.6, body: { fixed: 2.9 },
    ev: {
      timeScale: 12,
      phases: [
        phase('g1', 'Set 1', 200, 1.3, { need: { gut: 9 } }), phase('b1', 'Change ends', 170, 0.15, { timed: true, need: { gut: 9 } }),
        phase('g2', 'Set 2', 200, 1.3, { need: { gut: 9 } }), phase('b2', 'Change ends', 170, 0.15, { timed: true, need: { gut: 9 } }),
        phase('g3', 'Set 3', 170, 1.45, { need: { gut: 9 } }),
      ],
    },
    goals: [{ organ: 'gut', min: 0.5, text: 'Keep the gut 50% supplied on average' }],
    intro: 'You ate just before the match. Feed the gut in the breaks and the legs in the sets.',
    learned: 'Blood is time-shared. What the gut gets during a break costs the legs nothing.',
    hint: 'Open the gut fully when you change ends and squeeze it during the sets.',
    limit: 1350,
  },
  {
    id: 'rally', chapter: 2, name: 'Rally', sport: 'padel', organs: ['brain', 'gut', ...LEGS], valves: ['legs', 'gut'], slots: 2,
    meal: 2.6, body: { fixed: 2.75 },
    ev: {
      timeScale: 8,
      phases: [phase('match', 'Match', 0, 0, { need: { gut: 9 }, random: { count: 5, work: 420, rest: 380, spread: 0.6, hard: { legs: 1.4 }, easy: { legs: 0.12 } } })],
    },
    goals: [{ organ: 'gut', min: 0.46, text: 'Keep the gut 46% supplied on average' }],
    intro: 'Nobody knows when the next rally starts, so a fixed plan fails. Give the body a reflex.',
    learned: 'A reflex reacts to what happens, not to what you expected.',
    hint: 'When the legs run short of oxygen, close the gut. Until they are fine again.',
    limit: 1250,
  },
  {
    id: 'long-deuce', chapter: 2, name: 'Long Deuce', sport: 'padel', organs: ['brain', 'cor', 'gut', ...LEGS, ...SKIN], valves: ['legs', 'gut', 'skin'], slots: 3,
    meal: 2.6, body: { fixed: 2.65, startTemp: 38.1, skinTemp: 33.5 },
    ev: {
      timeScale: 12,
      phases: [phase('deuce', 'Deuce', 0, 0, { need: { gut: 9 }, random: { count: 7, work: 700, rest: 600, spread: 0.8, hard: { legs: 1.35 }, easy: { legs: 0.12 } } })],
    },
    goals: [{ organ: 'gut', min: 0.46, text: 'Keep the gut 46% supplied on average' }],
    intro: 'Cool down and digest between points, play in between. A rule that lets go too early will flutter.',
    learned: 'Leave a gap between “when” and “until”. That gap is what makes a reflex calm.',
    hint: 'Set the “until” value well away from the “when” value.',
    limit: 1900,
  },
  {
    id: 'the-match', chapter: 2, name: 'The Match', isEvent: true, sport: 'padel', organs: ['brain', 'cor', 'gut', ...LEGS, ...SKIN], valves: ['legs', 'gut', 'skin'], slots: 4,
    meal: 2.6, body: { fixed: 2.7, startTemp: 37.5 },
    ev: {
      timeScale: 14,
      phases: [
        phase('match', 'Match 1: fast points', 0, 0, { need: { gut: 9 }, random: { count: 5, work: 360, rest: 420, spread: 0.6, hard: { legs: 1.45 }, easy: { legs: 0.15 } } }),
        phase('match', 'Match 2: long rallies', 0, 0, { need: { gut: 9 }, random: { count: 3, work: 420, rest: 380, spread: 0.9, hard: { legs: 1.25 }, easy: { legs: 0.15 } } }),
        phase('match', 'Match 3: midday sun', 0, 0, { need: { gut: 9 }, skinTemp: 34, random: { count: 5, work: 400, rest: 420, spread: 0.8, hard: { legs: 1.35 }, easy: { legs: 0.2 } } }),
      ],
    },
    goals: [{ organ: 'gut', min: 0.5, text: 'Keep the gut 50% supplied on average' }],
    intro: 'Three matches, three characters, one body. Your network and your reflexes must survive all of them.',
    learned: 'A robust design is not perfect anywhere, but it is good everywhere.',
    hint: 'One reflex for the gut and one for the skin already go a long way.',
    limit: 3300, points: 4,
  },
  {
    id: 'arms-first', chapter: 3, name: 'Arms First', sport: 'swim', organs: ['brain', 'armL', 'armR', ...LEGS], valves: ['arms', 'legs'], slots: 1,
    body: { pvHalf: 3 },
    ev: { timeScale: 14, phases: [phase('pull', 'Pull', 420, 0.35, { int: { arms: 1.7, legs: 0.4 } }), phase('kick', 'Pull and kick', 420, 0.6, { int: { arms: 1.8, legs: 0.8 } })] },
    intro: 'In the water the arms do the work. The big roads must run upwards now.',
    learned: 'The best network depends on the sport. A runner’s body is a slow swimmer.',
    hint: 'Wide roads to the arms, modest ones to the legs.',
    limit: 1450,
  },
  {
    id: 'cold-water', chapter: 3, name: 'Cold Water', sport: 'swim', organs: ['brain', 'armL', 'armR', ...LEGS, ...SKIN], valves: ['arms', 'legs', 'skin'], slots: 2,
    body: { pvHalf: 3, startTemp: 38 },
    ev: {
      timeScale: 26,
      phases: [
        phase('beach', 'Beach run', 700, 1.15, { skinTemp: 33 }),
        phase('swim', 'Cold swim', 1100, 0.35, { int: { arms: 1.6, legs: 0.5 }, skinTemp: 9 }),
      ],
    },
    intro: 'First a hot run over the beach, then cold water. The skin that saves you on land will chill you in the sea.',
    learned: 'Lying flat brings blood back easily. In the cold, the skin is a leak you want to close.',
    hint: 'Open the skin on the beach and close it in the water.',
    limit: 3500,
  },
  {
    id: 'hold-breath', chapter: 3, name: 'Hold Your Breath', sport: 'swim', organs: ['brain', 'cor', 'armL', 'armR', ...LEGS], valves: ['arms', 'legs'], slots: 3,
    body: { pvHalf: 3, breath: { depth: 0.72, period: 9 } },
    ev: { timeScale: 12, phases: [phase('under', 'Breathe every fifth stroke', 720, 0.3, { int: { arms: 1.6, legs: 0.4 } })] },
    intro: 'You breathe every fifth stroke, so oxygen arrives in waves. The brain cannot wait for the next one.',
    learned: 'Spare flow is a buffer. The brain survives the dip because it had more than it needed.',
    hint: 'Give the brain and the heart muscle one size more than usual.',
    limit: 1500,
  },
  {
    id: 'fifteen-hundred', chapter: 3, name: '1500 m', isEvent: true, sport: 'swim',
    organs: ['brain', 'cor', 'liver', 'gut', 'armL', 'armR', ...LEGS, ...SKIN], valves: ['arms', 'legs', 'gut', 'liver', 'skin'], slots: 4,
    body: { pvHalf: 3, glycogen: 0.3, skinTemp: 26, breath: { depth: 0.35, period: 7 } },
    ev: {
      timeScale: 24,
      phases: [
        phase('out', 'Out', 700, 0.3, { int: { arms: 1.4, legs: 0.4 } }), phase('buoy', 'Round the buoy', 500, 0.3, { int: { arms: 1.7, legs: 0.45 } }),
        phase('back', 'Back to shore', 700, 0.45, { int: { arms: 1.55, legs: 0.6 } }),
      ],
    },
    intro: 'Half an hour of swimming on a half-empty tank. The liver and the gut can top up the fuel.',
    learned: 'In long events the kitchen matters as much as the engine.',
    hint: 'Keep blood going to the liver and gut, or the arms run dry on the way back.',
    limit: 3600, points: 4,
  },
  {
    id: 'sled', chapter: 4, name: 'Sled', sport: 'hyrox', organs: ['brain', 'cor', 'torso', ...LEGS], valves: ['legs', 'torso'], slots: 3,
    body: { bedConductance: 0.72 },
    ev: {
      timeScale: 5,
      phases: [phase('push', 'Sled push', 95, 1.5, { int: { legs: 1.7, torso: 1.2 }, ramp: 1 }), phase('turn', 'Turn', 25, 0.3, { timed: true }), phase('pull', 'Sled pull', 110, 1.3, { int: { legs: 1.5, torso: 1.7 }, ramp: 1 })],
    },
    intro: 'Hard-working muscles squeeze their own vessels shut. Only high pressure gets blood through.',
    learned: 'When the muscle itself is the bottleneck, pressure is what you pay with.',
    hint: 'Smaller vessels keep more blood for pressure.',
    limit: 420,
  },
  {
    id: 'full-body', chapter: 4, name: 'Full Body', sport: 'hyrox', organs: ['brain', 'cor', 'torso', 'armL', 'armR', ...LEGS], valves: ['legs', 'arms', 'torso'], slots: 3,
    ev: {
      timeScale: 9,
      phases: [
        phase('row', 'Row', 190, 1, { weight: { legs: 1.6, arms: 0.7, torso: 0.7 }, int: { legs: 0.95, arms: 0.95, torso: 0.9 } }), phase('burpees', 'Burpees', 170, 1, { weight: { legs: 0.7, arms: 1.8, torso: 0.9 }, int: { legs: 1.1, arms: 0.9, torso: 1 } }),
        phase('walls', 'Wall balls', 170, 1, { weight: { legs: 1.8, arms: 0.5, torso: 0.6 }, int: { legs: 1.15, arms: 0.7, torso: 0.8 } }),
      ],
    },
    intro: 'Arms, legs and torso together ask for more than the heart can pump. You have to choose.',
    learned: 'There is no network that feeds everything at once. Choosing is designing.',
    hint: 'It can pay to squeeze one muscle group so the others work well.',
    limit: 1050,
  },
  {
    id: 'compromised', chapter: 4, name: 'Compromised Running', sport: 'hyrox', organs: ['brain', 'cor', 'liver', 'armL', 'armR', ...LEGS], valves: ['legs', 'arms', 'liver'], slots: 3,
    body: { startLegLactate: 22, startLactate: 10 },
    ev: { timeScale: 7, phases: [phase('jelly', 'Jelly legs', 170, 0.8), phase('settle', 'Settle', 220, 1.15), phase('push', 'Push on', 120, 1.3)] },
    intro: 'You step off the sled with legs full of lactate, and now you have to run.',
    learned: 'The heart, the liver and idle arms eat lactate. Send it past them and the legs come back.',
    hint: 'Idle arms burn lactate too. Give them some blood.',
    limit: 900,
  },
  {
    id: 'hyrox', chapter: 4, name: 'Hyrox', isEvent: true, sport: 'hyrox',
    organs: ['brain', 'cor', 'liver', 'torso', 'armL', 'armR', ...LEGS, ...SKIN], valves: ['legs', 'arms', 'torso', 'liver', 'skin'], slots: 5,
    body: { glycogen: 0.85 },
    ev: {
      timeScale: 34,
      phases: [
        phase('run', 'Run 1', 250, 1.05), phase('ski', 'SkiErg', 230, 0.45, { weight: { legs: 0.5, arms: 1.6, torso: 1.3 }, int: { legs: 0.45, arms: 1.05, torso: 1 } }),
        phase('run', 'Run 2', 250, 1.05), phase('push', 'Sled push', 120, 1.35, { weight: { legs: 1.6, arms: 0.3, torso: 0.9 }, int: { legs: 1.35, arms: 0.35, torso: 0.8 } }),
        phase('run', 'Run 3', 250, 1.05), phase('pull', 'Sled pull', 180, 1, { weight: { legs: 1.1, arms: 1.4, torso: 1 }, int: { legs: 0.95, arms: 0.95, torso: 0.9 } }),
        phase('run', 'Run 4', 250, 1.05), phase('burpee', 'Burpee broad jumps', 210, 1, { weight: { legs: 1.2, arms: 1.1, torso: 0.8 }, int: { legs: 1, arms: 0.7, torso: 0.8 } }),
        phase('run', 'Run 5', 250, 1.05), phase('row', 'Rowing', 240, 0.85, { weight: { legs: 1.4, arms: 0.8, torso: 0.8 }, int: { legs: 0.85, arms: 0.75, torso: 0.7 } }),
        phase('run', 'Run 6', 250, 1.05), phase('carry', 'Farmers carry', 100, 0.8, { weight: { legs: 0.9, arms: 1.6, torso: 0.7 }, int: { legs: 0.8, arms: 0.9, torso: 0.6 } }),
        phase('run', 'Run 7', 250, 1.05), phase('lunge', 'Sandbag lunges', 210, 1.15, { weight: { legs: 1.6, arms: 0.2, torso: 0.7 }, int: { legs: 1.15, arms: 0.3, torso: 0.7 } }),
        phase('run', 'Run 8', 250, 1.15), phase('wall', 'Wall balls', 240, 1.05, { weight: { legs: 1.7, arms: 0.7, torso: 0.6 }, int: { legs: 1.05, arms: 0.7, torso: 0.7 } }),
      ],
    },
    intro: 'Eight runs, eight stations, one network. Everything you learned comes back.',
    learned: 'That is a whole body, designed by you.',
    hint: 'Runs and stations want different valves. Start with a good network for the runs.',
    limit: 6600, points: 6,
  },
];

export const LEVELS: Level[] = DRAFTS.map((d, i) => ({
  isEvent: false, goals: [], valves: [], slots: 0, body: {}, points: 1, meal: 1, ...d, n: i + 1,
}));
export const levelById = (id: string): Level | undefined => LEVELS.find((l) => l.id === id);
