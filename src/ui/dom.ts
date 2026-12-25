type Child = Node | string | number | false | null | undefined;
type Props = Record<string, unknown>;

/** Tiny element builder: h('button.primary', { onclick }, 'Start'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K | `${K}.${string}`, props?: Props | Child, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name!) as HTMLElementTagNameMap[K];
  if (cls.length) el.className = cls.join(' ');
  if (props && typeof props === 'object' && !(props instanceof Node)) apply(el, props as Props);
  else if (props !== undefined && props !== null && props !== false) kids.unshift(props as Child);
  add(el, kids);
  return el;
}
function apply(el: HTMLElement, props: Props): void {
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style') el.style.cssText = v as string;
    else if (k === 'class') el.className += ' ' + (v as string);
    else if (k in el && k !== 'list' && typeof v !== 'string') (el as unknown as Props)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}
export function add(el: Node, kids: Child[]): void {
  for (const c of kids) if (c !== false && c !== null && c !== undefined) el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
}
export const clear = (el: Element, ...kids: Child[]): void => {
  el.replaceChildren();
  add(el, kids);
};
export function svg(markup: string, cls = 'icon'): SVGElement {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  const s = t.content.firstElementChild as SVGElement;
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  return s;
}

const I = (d: string, extra = ''): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d ? `<path d="${d}"/>` : ''}${extra}</svg>`;
/** All icons are drawn here, in one line weight. */
export const ICONS = {
  back: I('M15 5l-7 7 7 7'),
  close: I('M6 6l12 12M18 6L6 18'),
  undo: I('M9 5L4 10l5 5M4 10h10a5 5 0 010 10h-3'),
  redo: I('M15 5l5 5-5 5M20 10H10a5 5 0 000 10h3'),
  flow: I('M3 9c4-4 6 4 10 0s5 0 8 0M3 16c4-4 6 4 10 0s5 0 8 0'),
  pressure: I('M4 18a9 9 0 1116 0M12 15l4-6', '<circle cx="12" cy="15.5" r="1.4" fill="currentColor"/>'),
  oxygen: I('', '<circle cx="9.5" cy="12" r="5.5"/><circle cx="18" cy="16.5" r="2.5"/>'),
  heat: I('M10 13V5a2 2 0 014 0v8a4 4 0 11-4 0z', '<circle cx="12" cy="16.5" r="1.4" fill="currentColor"/>'),
  valve: I('M3 12h5M16 12h5', '<circle cx="12" cy="12" r="4"/><path d="M9.5 14.5l5-5"/>'),
  nerve: I('M13 3L6 13h5l-1 8 8-11h-6z'),
  play: I('', '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>'),
  pause: I('M9 6v12M15 6v12'),
  stop: I('', '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/>'),
  trash: I('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13'),
  check: I('M5 13l4.5 4.5L19 7'),
  warn: I('M12 4L2.8 19.5h18.4zM12 10v4', '<circle cx="12" cy="16.8" r=".6" fill="currentColor"/>'),
  menu: I('', '<circle cx="12" cy="5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="19" r="1.6" fill="currentColor"/>'),
  gear: I('M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1', '<circle cx="12" cy="12" r="4"/>'),
  book: I('M12 7c-2-2-5-2.5-8-2.5v13c3 0 6 .5 8 2.5 2-2 5-2.5 8-2.5v-13c-3 0-6 .5-8 2.5zM12 7v13'),
  lock: I('M8 11V8a4 4 0 018 0v3', '<rect x="6" y="11" width="12" height="9" rx="2"/>'),
  to: I('M5 12h13M13 7l5 5-5 5'),
  plus: I('M12 5v14M5 12h14'),
  minus: I('M5 12h14'),
  up: I('M12 19V6M6 12l6-6 6 6'),
  bulb: I('M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9V16h7v-2.1A6 6 0 0012 3z'),
  loop: I('M20 12a8 8 0 11-2.5-5.8M20 3v4.5h-4.5'),
  day: I('M4 9h16M8 3v4M16 3v4', '<rect x="4" y="5" width="16" height="15" rx="3"/><circle cx="12" cy="14.5" r="2" fill="currentColor"/>'),
  wave: I('M2 12h4l2-6 4 12 3-9 2 3h5'),
  sand: I('M5 4h14M5 20h14M7 4c0 5 10 6 10 16M17 4c0 5-10 6-10 16'),
  train: I('M4 9v6M8 6v12M8 12h8M16 6v12M20 9v6'),
  ghost: I('M6 20V11a6 6 0 0112 0v9l-3-2-3 2-3-2z', '<circle cx="10" cy="11" r=".8" fill="currentColor"/><circle cx="14" cy="11" r=".8" fill="currentColor"/>'),
  chart: I('M4 4v16h16M8 15l3-5 4 3 4-7'),
  target: I('', '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>'),
} as const;
export type IconName = keyof typeof ICONS;
export const icon = (n: IconName, cls = 'icon'): SVGElement => svg(ICONS[n], cls);

export function button(label: Child, onclick: () => void, opts: { icon?: IconName; cls?: string; title?: string; id?: string; disabled?: boolean } = {}): HTMLButtonElement {
  return h('button', {
    type: 'button', class: opts.cls ?? '', 'aria-label': opts.title, id: opts.id, disabled: opts.disabled, onclick,
  }, opts.icon ? icon(opts.icon) : null, label ? h('span', label) : null);
}
/**
 * After a quick swipe Chrome treats the next tap as "stop the fling" and drops its click. Places
 * that handle dragging themselves opt out, so the button you press right after always works.
 */
export const noFling = (el: HTMLElement): void => el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
export const clock = (s: number): string => {
  const m = Math.floor(Math.round(s) / 60);
  const r = Math.round(s) % 60;
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
};
