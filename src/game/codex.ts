import type { Design } from '../sim/design';
import { touching } from '../sim/design';
import type { Result, Task } from '../sim/evaluate';
import type { Run } from '../sim/run';
import { smooth } from '../sim/physio';
import type { Save } from './save';

export interface Card {
  id: string;
  title: string;
  text: string;
  /** How to find it, shown while it is still closed. */
  clue: string;
  art: string;
}
const C = '#ff6f52';
const V = '#7b5cd6';
const B = '#efe6d8';
const G = '#ffd66b';
const art = (body: string): string => `<svg viewBox="0 0 320 104" fill="none" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
const p = (d: string, c: string, w: number, extra = ''): string => `<path d="${d}" stroke="${c}" stroke-width="${w}" ${extra}/>`;

export const CARDS: Card[] = [
  { id: 'loop', title: 'The great loop', clue: 'Finish your first walk.', text: 'At rest the heart pumps about 5 litres a minute, so all of your blood passes through it roughly once a minute. Hard exercise makes that four times as much, and elite endurance athletes go further still.', art: art(p('M60 52c0-34 80-34 100-34s100 0 100 34', C, 9) + p('M260 52c0 34-80 34-100 34S60 86 60 52', V, 9) + `<circle cx="60" cy="52" r="15" fill="${B}"/><circle cx="260" cy="52" r="11" stroke="${B}" stroke-width="4"/>`) },
  { id: 'width', title: 'Four sizes is double', clue: 'Finish a level with vessels of different sizes.', text: 'Flow through a tube grows with the fourth power of its width. Twice as wide carries sixteen times as much. That is why your body steers blood by narrowing small arteries just a little.', art: art(p('M20 30H300', C, 7) + p('M20 74H300', C, 28)) },
  { id: 'murray', title: 'Murray’s law', clue: 'Finish with a shared vessel that is wider than both of its branches.', text: 'Where a vessel splits efficiently, the cubes of the branch widths add up to the cube of the trunk. For two equal branches each is about 1.3 sizes smaller than the trunk. Trees and lungs come close to the same rule.', art: art(p('M20 52H150', C, 26) + p('M150 48C200 40 220 24 300 22', C, 20) + p('M150 56C200 64 220 80 300 82', C, 20)) },
  { id: 'five', title: 'Only five litres', clue: 'Let wide vessels swallow more than 0.7 litres.', text: 'You have far more room in your vessels than blood to fill them. At rest more than half of it waits in the veins. If everything opened at once, pressure would vanish.', art: art(`<rect x="24" y="36" width="272" height="32" rx="16" fill="#1a2236"/><rect x="24" y="36" width="142" height="32" rx="16" fill="#3b4661"/><rect x="150" y="36" width="70" height="32" fill="${C}"/><rect x="220" y="36" width="40" height="32" fill="${V}"/><rect x="260" y="36" width="36" height="32" rx="14" fill="${B}"/>`) },
  { id: 'faint', title: 'Why people faint', clue: 'Faint once.', text: 'The brain has almost no oxygen store. When its supply drops you lose consciousness within seconds, fall over, and end up flat. That is often the cure: blood no longer has to climb.', art: art(p('M20 40H120L150 88H300', B, 5) + `<circle cx="60" cy="24" r="9" fill="${B}"/>`) },
  { id: 'coronary', title: 'The heart feeds itself first', clue: 'Keep the heart muscle supplied through a whole event.', text: 'The heart muscle takes about three quarters of the oxygen from its blood even when you rest. It cannot take much more, so when it works harder it simply needs more flow.', art: art(`<path d="M160 88c-40-26-52-42-46-58 6-15 34-14 46 6 12-20 40-21 46-6 6 16-6 32-46 58z" stroke="${B}" stroke-width="4"/>` + p('M160 36c-14 8-24 18-26 32M160 36c14 8 24 18 26 32', C, 5)) },
  { id: 'warm', title: 'Warming up', clue: 'See the pressure dip when muscles open fast.', text: 'Muscles ask for oxygen at once, but heart and breathing need a minute or two to follow. A warm-up closes that gap before it hurts.', art: art(p('M20 30H90V84H150', C, 5) + p('M20 84C100 84 130 34 300 30', B, 5) + p('M150 84H160', C, 5)) },
  { id: 'heat', title: 'Mostly a heater', clue: 'Let the core pass 38.8 °C.', text: 'Only about a quarter of the energy in your muscles becomes movement. The rest is heat. In a hard run most of it leaves through blood in the skin and the sweat on top of it.', art: art(`<rect x="24" y="40" width="68" height="26" rx="13" fill="${B}"/><rect x="100" y="40" width="196" height="26" rx="13" fill="${C}"/>`) },
  { id: 'reuse', title: 'Second-hand blood', clue: 'Send blood from one organ through another.', text: 'Your body does this too. Blood from the gut does not go straight home: it passes through the liver first, which sorts what you ate before the rest of the body sees it.', art: art(`<circle cx="100" cy="52" r="22" stroke="${B}" stroke-width="4"/><circle cx="220" cy="52" r="22" stroke="${B}" stroke-width="4"/>` + p('M20 52H76', C, 9) + p('M126 52H196', '#c2508a', 9) + p('M244 52H300', V, 9)) },
  { id: 'lactate', title: 'Lactate is not the villain', clue: 'Push blood lactate above 8 mmol/L.', text: 'Lactate appears when sugar is burned faster than the mitochondria can keep up. It marks a hard effort, but it is not what makes you sore the next day.', art: art(p('M20 84C120 84 150 74 200 50S270 16 300 14', C, 6)) },
  { id: 'fuel2', title: 'Hearts like lactate', clue: 'Finish while the heart burns plenty of lactate.', text: 'Lactate travels. Resting muscles, the liver and above all the heart take it up. During hard exercise it can become the heart’s favourite fuel.', art: art(`<circle cx="70" cy="52" r="20" stroke="${C}" stroke-width="5"/><circle cx="250" cy="52" r="20" fill="${B}"/>` + p('M96 52H222', G, 5, 'stroke-dasharray="2 14"')) },
  { id: 'gut', title: 'Not right after lunch', clue: 'Squeeze the gut to under a third during an event.', text: 'In hard exercise the flow to the gut can fall by up to 80 percent. That is fine for a while, and the reason a big meal before a match feels like a stone.', art: art(p('M40 30c40-20 60 40 100 20s60-30 100-6 40 30 40 36', V, 12) + p('M40 74c60 10 90 20 140 6', V, 5)) },
  { id: 'reflex', title: 'Pressure sensors in your neck', clue: 'Let a reflex fire.', text: 'Stretch sensors in the neck arteries and the aorta report the pressure of every beat. When you stand up, they speed up the heart and tighten vessels before you notice anything.', art: art(p('M20 80C90 80 110 24 180 24S270 60 300 60', G, 4) + `<circle cx="20" cy="80" r="8" fill="${G}"/><circle cx="300" cy="60" r="8" fill="${G}"/>`) },
  { id: 'flutter', title: 'When reflexes hunt', clue: 'Make a reflex flutter.', text: 'Every loop with a delay can overshoot. Real blood pressure swings gently about once every ten seconds for that reason. Engineers and bodies solve it alike, with a gap between on and off.', art: art(p('M20 52c15-40 25-40 40 0s25 40 40 0 25-40 40 0 25 40 40 0 25-40 40 0 25 40 40 0 25-40 40 0', G, 5)) },
  { id: 'cold', title: 'Cold water', clue: 'Swim in cold water.', text: 'Water takes heat from you around twenty-five times faster than still air. The body answers by shutting the skin, which is why fingers go numb long before the core cools.', art: art(p('M20 40c30-16 50 16 80 0s50 16 80 0 50 16 80 0 30 6 40 4', '#6fc7d9', 6) + p('M20 72c30-16 50 16 80 0s50 16 80 0 50 16 80 0 30 6 40 4', '#6fc7d9', 6)) },
  { id: 'breath', title: 'Oxygen in waves', clue: 'Finish on held breath.', text: 'Blood leaves the lungs almost full of oxygen, so a normal breath barely changes it. Hold your breath while you work hard and the next wave of blood arrives emptier. Spare flow to the brain covers the dip.', art: art(p('M20 52c30-50 50-50 80 0s50 50 80 0 50-50 80 0 30 34 40 40', C, 7)) },
  { id: 'tank', title: 'Ninety minutes in the tank', clue: 'Run low on fuel.', text: 'Muscles and liver store roughly 500 grams of glycogen, enough for around ninety minutes of hard work. After that the pace depends on what you eat and what the liver can still make.', art: art(`<rect x="110" y="18" width="100" height="68" rx="14" stroke="${B}" stroke-width="4"/><rect x="118" y="64" width="84" height="14" rx="6" fill="${G}"/>`) },
  { id: 'squeeze', title: 'Muscles that choke themselves', clue: 'Finish the sled.', text: 'A strong contraction presses the vessels inside the muscle shut. Blood gets through between efforts, or when pressure is high enough. It is why holding a heavy weight burns so fast.', art: art(p('M20 52H110M210 52H300', C, 18) + p('M110 52H210', C, 5) + p('M160 10V34M160 94V70', B, 5)) },
  { id: 'training', title: 'What training changes', clue: 'Finish with an adaptation active.', text: 'Plasma volume grows within a week or two. A bigger stroke, more capillaries and more mitochondria take months. Detraining reverses the list in about the same order.', art: art(p('M40 84V60M100 84V48M160 84V36M220 84V26M280 84V18', B, 18)) },
  { id: 'simple', title: 'Where OMLOOP simplifies', clue: 'Open from the start.', text: 'Real vessels are elastic, the heart keeps its pressure in a narrow band, and gravity matters more. Here the lungs always keep up, skin sees one core temperature, a single tank holds all fuel, and lactate spreads faster than in life. The laws of flow, volume and oxygen are the real ones.', art: art(p('M30 80L160 20L290 80', B, 5, 'stroke-dasharray="1 12"') + `<circle cx="160" cy="20" r="8" fill="${B}"/>`) },
];

/** Look at a finished run and open the cards it showed. */
export function discover(s: Save, run: Run, task: Task, r: Result, d: Design): string[] {
  const has = (k: string): boolean => task.organs.some((o) => o.kind === k);
  const f = run.frames;
  const max = (g: (i: number) => number): number => f.reduce((a, _, i) => Math.max(a, g(i)), -Infinity);
  const start = f[0]!.pa;
  const fired = run.log.filter((l) => l.kind === 'rule-on').length;
  const gut = task.organs.findIndex((o) => o.kind === 'gut');
  const sizes = new Set(d.vessels.map((v) => v.size));
  const found: Record<string, boolean> = {
    simple: true,
    loop: r.completed,
    width: r.completed && sizes.size > 1,
    murray: r.completed && Object.keys(d.nodes).some((n) => {
      const t = touching(d, n).map((v) => v.size).sort((a, b) => b - a);
      return t.length === 3 && t[0]! > t[1]! && t[0]! > t[2]!;
    }),
    five: run.net.vesselVolume > 0.7,
    faint: r.fail === 'pressure' || r.fail === 'brain',
    coronary: r.completed && has('cor'),
    warm: f.some((x) => x.t < 20 && x.pa < start - 30),
    heat: max((i) => f[i]!.core) > 38.8,
    reuse: d.vessels.some((v) => v.kind === 'v' && (v.b.endsWith('.i') || v.a.endsWith('.i'))),
    lactate: max((i) => f[i]!.lac) > 8,
    fuel2: r.completed && has('cor') && max((i) => f[i]!.lac) > 6,
    gut: gut >= 0 && f.some((x) => x.organs[gut]!.valve < 0.33),
    reflex: fired > 0,
    flutter: fired > 14,
    cold: task.ev.phases.some((q) => (q.skinTemp ?? task.body.skinTemp) < 22),
    breath: r.completed && (task.body.breath?.depth ?? 0) > 0.5,
    tank: smooth(0, 0.18, run.glycogen + 0.1 * run.sugar) < 0.95,
    squeeze: r.completed && task.body.bedConductance < 0.9,
    training: r.completed && s.loadout.length > 0,
  };
  const fresh = CARDS.filter((c) => found[c.id] && !s.codex.includes(c.id)).map((c) => c.id);
  s.codex.push(...fresh);
  s.codexNew.push(...fresh);
  return fresh;
}
