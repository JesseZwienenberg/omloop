import type { Scene } from '../render/scene';

export interface Handlers {
  /** A finger went down and started to move. Return false to let the drag pan instead. */
  start(x: number, y: number): boolean;
  move(x: number, y: number): void;
  end(x: number, y: number): void;
  cancel(): void;
  tap(x: number, y: number): void;
  /** Held still for a moment. Return true to take over the drag. */
  hold(x: number, y: number): boolean;
}

/** One finger draws, two fingers pan and zoom, wheel zooms. */
export function gestures(el: HTMLElement, scene: Scene, h: Handlers): () => void {
  const at = new Map<number, { x: number; y: number }>();
  let mode: 'none' | 'wait' | 'draw' | 'pan' | 'pinch' = 'none';
  let origin = { x: 0, y: 0 };
  let timer = 0;
  const pos = (e: PointerEvent): { x: number; y: number } => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: PointerEvent): void => {
    if (e.target !== el && !(e.target instanceof HTMLCanvasElement)) return;
    el.setPointerCapture(e.pointerId);
    const p = pos(e);
    at.set(e.pointerId, p);
    clearTimeout(timer);
    if (at.size === 1) {
      origin = p;
      mode = e.button === 1 || e.button === 2 ? 'pan' : 'wait';
      timer = window.setTimeout(() => {
        if (mode === 'wait' && h.hold(origin.x, origin.y)) mode = 'draw';
      }, 330);
    } else if (at.size === 2) {
      if (mode === 'draw') h.cancel();
      mode = 'pinch';
    }
  };
  const move = (e: PointerEvent): void => {
    const old = at.get(e.pointerId);
    if (!old) return;
    const p = pos(e);
    if (mode === 'pinch' && at.size >= 2) {
      const [a, b] = [...at.entries()].map(([id, q]) => (id === e.pointerId ? { was: q, now: p } : { was: q, now: q }));
      const d0 = Math.hypot(a!.was.x - b!.was.x, a!.was.y - b!.was.y);
      const d1 = Math.hypot(a!.now.x - b!.now.x, a!.now.y - b!.now.y);
      const cx = (a!.now.x + b!.now.x) / 2;
      const cy = (a!.now.y + b!.now.y) / 2;
      scene.panZoom(cx - (a!.was.x + b!.was.x) / 2, cy - (a!.was.y + b!.was.y) / 2, d0 > 10 ? d1 / d0 : 1, cx, cy);
    } else if (mode === 'wait' && Math.hypot(p.x - origin.x, p.y - origin.y) > 7) {
      clearTimeout(timer);
      mode = h.start(origin.x, origin.y) ? 'draw' : 'pan';
      if (mode === 'draw') h.move(p.x, p.y);
    } else if (mode === 'draw') {
      for (const q of e.getCoalescedEvents?.() ?? []) {
        const c = pos(q);
        h.move(c.x, c.y);
      }
      h.move(p.x, p.y);
    } else if (mode === 'pan') scene.panZoom(p.x - old.x, p.y - old.y, 1, p.x, p.y);
    at.set(e.pointerId, p);
  };
  const up = (e: PointerEvent): void => {
    if (!at.has(e.pointerId)) return;
    const p = pos(e);
    at.delete(e.pointerId);
    clearTimeout(timer);
    if (at.size) return;
    if (mode === 'draw') h.end(p.x, p.y);
    else if (mode === 'wait' && e.type === 'pointerup') h.tap(origin.x, origin.y);
    mode = 'none';
  };
  const cancel = (e: PointerEvent): void => {
    at.delete(e.pointerId);
    clearTimeout(timer);
    if (mode === 'draw') h.cancel();
    if (!at.size) mode = 'none';
  };
  const wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const r = el.getBoundingClientRect();
    scene.panZoom(0, 0, Math.exp(-e.deltaY * 0.0014), e.clientX - r.left, e.clientY - r.top);
  };
  const menu = (e: Event): void => e.preventDefault();
  const still = (e: TouchEvent): void => e.preventDefault();
  el.addEventListener('touchstart', still, { passive: false });
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('wheel', wheel, { passive: false });
  el.addEventListener('contextmenu', menu);
  return () => {
    clearTimeout(timer);
    el.removeEventListener('touchstart', still);
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', cancel);
    el.removeEventListener('wheel', wheel);
    el.removeEventListener('contextmenu', menu);
  };
}
