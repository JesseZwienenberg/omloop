import { branchSize, trunk, vesselsOf, type Lesson, type Situation, type Step } from '../game/coach';
import type { VesselKind } from '../sim/design';
import { vesselCurve } from '../sim/design';
import { curve, nearest, type Pt } from '../sim/geom';
import { anatomy, portsFor } from './anatomy';

/**
 * The guided levels. One idea per level, one action per step, in words that need no biology.
 * `{red}` and `{purple}` become the names of the colours the player really sees.
 */

const at = (s: Situation, organ: string): number => s.organs.indexOf(organ);
const fed = (s: Situation, organ: string): boolean => s.fed[at(s, organ)] ?? false;
const drained = (s: Situation, organ: string): boolean => s.drained[at(s, organ)] ?? false;
const place = (organ: string) => anatomy('walk').organs[organ]!;
const minutes = (t: number): string => `${Math.max(1, Math.round(t / 60))} minutes`;

const read = (id: string, title: string, text: Step['text'], more: Partial<Step> = {}): Step => ({ id, title, text, button: 'Got it', done: (s) => s.read.has(id), ...more });

/** Blood goes in, but it is stuck there. */
const wayBack = (title: string, text: string): Step => ({
  id: 'way-back', title, text,
  done: (s) => !s.organs.some((o) => fed(s, o) && !drained(s, o)),
  aim: (s) => {
    const o = s.organs.find((x) => fed(s, x) && !drained(s, x))!;
    return { dots: [o + '.o', 'V'], wayBack: o };
  },
});

const LEG_WAY: Pt[] = [[6.5, 57], [3, 65], [0, 82], [-1, 98]];
const firstLeg = (title: string, text: string): Step => ({
  id: 'first-leg', title, text,
  done: (s) => fed(s, 'legL') || fed(s, 'legR'),
  aim: () => ({ dots: ['A', 'legL.i'], trace: { pts: [...LEG_WAY, place('legL').i], kind: 'a' } }),
});
/** From the nearest point of what is already there. */
const branch = (title: string, text: string): Step => ({
  id: 'branch', title, text,
  done: (s) => fed(s, 'legL') && fed(s, 'legR'),
  aim: (s) => {
    const [from, to] = fed(s, 'legL') ? ['legL', 'legR'] : ['legR', 'legL'];
    const ports = portsFor('walk', s.organs);
    const mid: Pt = [0, 94];
    const line = s.design.vessels.filter((v) => v.kind === 'a').map((v) => nearest(mid, vesselCurve(s.design, ports, v))).sort((a, b) => a.d - b.d)[0];
    const start = line?.at ?? place(from!).i;
    const end = place(to!).i;
    return { dots: [to + '.i'], trace: { pts: [start, [(start[0] + end[0]) / 2, start[1] + (end[1] - start[1]) * 0.35], end], kind: 'a' } };
  },
});

const LEGS = ['legL', 'legR'];
const widen = (kind: VesselKind, title: string, text: string): Step => ({
  id: 'widen-' + kind, title, text,
  done: (s) => {
    const t = trunk(s.design, kind);
    return !t || t.size >= Math.min(7, branchSize(s.design, kind, LEGS) + 2);
  },
  aim: (s) => ({ spot: trunk(s.design, kind)!.id }),
});

/** Until the network is good enough: point at the one change that helps most. */
const tune = (title: string, enough: (s: Situation) => boolean): Step => ({
  id: 'tune', title,
  text: (s) => s.best
    ? `Tap the glowing vessel, ${s.best.name}, and make it one size ${s.best.step > 0 ? 'wider' : 'narrower'}. That helps most right now.`
    : 'This network is too slow. Try another route: short vessels lose less pressure.',
  done: (s) => !s.forecast || enough(s),
  aim: (s) => (s.best ? { spot: s.best.vessel } : {}),
});
const fastEnough = (s: Situation): boolean => s.forecast!.completed;

const start = (title: string, text: (s: Situation) => string): Step => ({ id: 'start', title, text, done: () => false, aim: () => ({ ui: 'start' }) });
const goodFor = (s: Situation): string => (s.forecast ? `This network is good for about ${minutes(s.forecast.time)}, and the limit is ${minutes(s.limit)}.` : `The limit is ${minutes(s.limit)}.`);

const feed = (organ: string, title: string, text: string, by: Pt[]): Step => ({
  id: 'feed-' + organ, title, text,
  done: (s) => fed(s, organ),
  aim: () => ({ dots: ['A', organ + '.i'], trace: { pts: curve([[6.5, 57], ...by, place(organ).i]), kind: 'a' } }),
});
const thin = (organ: string, title: string, text: string): Step => {
  const wide = (s: Situation) => vesselsOf(s.design, organ).filter((v) => v.size > 3);
  return { id: 'thin-' + organ, title, text, done: (s) => !wide(s).length, aim: (s) => ({ spot: wide(s)[0]!.id }) };
};

/** Goes before every step: a vessel that does nothing confuses more than a missing one. */
export const LOOSE: Step = {
  id: 'loose', title: 'This vessel gets no blood',
  text: 'The glowing vessel is not connected to the heart. Blood only comes out of the big {red} dot below the heart. Take this vessel away and draw it again.',
  done: (s) => !s.loose.length,
  aim: (s) => ({ spot: s.loose[0]! }),
  button: 'Take it away',
  remove: (s) => s.loose,
};

export const LESSONS: Record<string, Lesson> = {
  'first-beat': {
    byHand: true,
    hide: { lenses: true, blood: true, vitals: true, facts: true, scores: true },
    run: 'Blood carries oxygen from the heart to the leg, and the leg uses it to walk. The bar at the top is the road to the finish.',
    steps: [
      {
        id: 'out', title: 'Bring blood to the leg',
        text: 'This athlete wants to walk, but the leg gets no blood. Put your finger on the glowing {red} dot at the heart and trace the line down to the leg.',
        done: (s) => fed(s, 'legR'),
        aim: () => ({ dots: ['A'], trace: { pts: [[6.5, 62], [5.2, 75], [4, 90], [4.4, 102], [place('legR').i[0] - 0.6, place('legR').i[1] - 5]], kind: 'a' } }),
      },
      wayBack('Now bring it back', 'Blood goes round and round, so it also needs a way home. Trace the line from the {purple} dot on the leg back up to the heart.'),
      start('It flows!', () => 'The ring shows that the leg gets all the blood it needs. Press Start and watch the athlete walk.'),
    ],
  },
  'two-legs': {
    hide: { lenses: true, blood: true, vitals: true, facts: true, scores: true },
    run: 'The number on a leg shows how much of the blood it needs it gets. More blood means a faster pace.',
    steps: [
      firstLeg('Two legs this time', 'Both legs need blood from the heart. Start with one: trace the line from the {red} dot at the heart to the leg.'),
      wayBack('It needs a way back', 'Trace the line from the {purple} dot on the leg back up to the heart.'),
      branch('Split the vessel', 'The other leg can share the same vessel. Put your finger on the {red} vessel where the line begins, and trace it to the other leg.'),
      wayBack('It needs a way back', 'Trace the line from the {purple} dot on the leg back up to the heart.'),
      read('numbers', 'What the numbers mean', (s) => `They show how much of the blood it needs each leg gets. More blood means a faster walk.${s.forecast ? ` Like this it takes about ${minutes(s.forecast.time)}.` : ''} You do not need 100%, only to finish within ${minutes(s.limit)}.`),
      widen('a', 'Give the blood more room', 'A narrow vessel holds blood back, a wide one lets it through. All blood for both legs has to pass the glowing part. Tap it to make it wider.'),
      widen('v', 'The way back too', 'Here the blood of both legs comes together again, so it is just as crowded. Tap the glowing part.'),
      tune('Not fast enough yet', fastEnough),
      start('Fast enough!', (s) => `${goodFor(s)} Press Start.`),
    ],
  },
  uphill: {
    carry: 'two-legs',
    hide: { lenses: true, vitals: true, facts: true },
    run: 'Climbing asks more of the legs than walking on the flat. Watch the numbers on the legs.',
    steps: [
      firstLeg('Uphill is harder', 'The legs need more blood now. Trace the line from the {red} dot at the heart to the leg.'),
      wayBack('It needs a way back', 'Trace the line from the {purple} dot on the leg back up to the heart.'),
      branch('Split the vessel', 'Put your finger on the {red} vessel where the line begins, and trace it to the other leg.'),
      wayBack('It needs a way back', 'Trace the line from the {purple} dot on the leg back up to the heart.'),
      read('bar', 'New: the blood bar', 'The bar at the top is all the blood in the body. The light part at the end is what makes pressure, and pressure pushes blood to the legs.', { aim: () => ({ ui: 'blood' }) }),
      read('wide', 'So why not make everything wide?', 'Let us try it. Keep an eye on the light part of the bar and on the numbers at the legs.', {
        button: 'Make everything wide',
        aim: () => ({ ui: 'blood' }),
        demo: {
          change: (d) => d.vessels.forEach((v) => { v.size = 9; }),
          title: 'Too wide', back: 'Put it back',
          text: 'The wide vessels swallowed the blood. Much less of the light part is left, so there is less pressure and the legs get less.',
        },
      }),
      tune('Find the middle', (s) => fastEnough(s) && (Math.min(...s.sat) >= 0.8 || !s.best)),
      start('A good balance', (s) => `Wide enough to let blood through, narrow enough to keep pressure. ${goodFor(s)} Press Start.`),
    ],
  },
  'long-walk': {
    carry: 'uphill',
    hide: {},
    run: 'If the brain or the heart runs short of blood, the walk ends early. Keep an eye on both.',
    steps: [
      firstLeg('First the legs', 'Trace the line from the {red} dot at the heart to the leg.'),
      wayBack('It needs a way back', 'Trace the line from the {purple} dot back to the heart.'),
      branch('Split the vessel', 'Put your finger on the {red} vessel where the line begins, and trace it to the other leg.'),
      wayBack('It needs a way back', 'Trace the line from the {purple} dot back to the heart.'),
      feed('brain', 'New: the brain', 'The legs are ready. On a long walk the brain needs blood too, or the athlete faints. Start at the big {red} dot below the heart, and follow the line up to the brain.', [[14, 52], [17, 42], [12, 28]]),
      wayBack('It needs a way back', 'Trace the line from the {purple} dot back to the heart.'),
      thin('brain', 'Small organ, thin vessel', 'The brain needs only a little blood. A thin vessel saves blood for the legs. Tap the glowing vessel.'),
      feed('cor', 'Feed the heart itself', 'The heart is a muscle and needs blood as well. Start at the big {red} dot again, and follow the short line to the small {red} dot just above it.', [[9.5, 53]]),
      wayBack('It needs a way back', 'Trace the line from the {purple} dot back to the heart.'),
      thin('cor', 'Thin is enough here too', 'The heart muscle needs only a little blood. Tap the glowing vessel.'),
      read('parts', 'This walk has three parts', 'With the buttons below you can look at each part. The hill is the hardest, so build for the hill.'),
      read('views', 'New: four ways to look', 'Flow, Pressure, Oxygen and Heat colour the same network in different ways. Flow is all you need for now.'),
      tune('Not fast enough yet', fastEnough),
      start('Ready for the long walk', (s) => `${goodFor(s)} Press Start.`),
    ],
  },
};
