import type { Sound } from '../audio/sound';
import type { Store } from '../game/save';
import type { Scene } from '../render/scene';
import { h } from './dom';
import type { Update } from './update';

export interface Screen {
  el: HTMLElement;
  /** Clean up before another screen takes over. */
  leave?: () => void;
  /** Android back inside the screen. Return true when it was used, e.g. to close a sheet. */
  back?: () => boolean;
}
export type Factory = () => Screen;

/** A plain stack of screens. Going back rebuilds the previous one, so it always shows fresh data. */
export class App {
  private readonly stack: Factory[] = [];
  private current: Screen | null = null;
  private toastTimer = 0;
  private toastEl: HTMLElement | null = null;

  constructor(readonly scene: Scene, readonly sound: Sound, readonly store: Store, readonly root: HTMLElement, readonly update: Update) {
    update.idle = () => this.renew();
    history.replaceState({ om: 0 }, '');
    history.pushState({ om: 1 }, '');
    addEventListener('popstate', () => {
      if (this.back()) history.pushState({ om: 1 }, '');
      else history.back();
    });
  }
  private show(f: Factory): void {
    this.current?.leave?.();
    this.root.replaceChildren();
    this.toastEl = null;
    this.current = f();
    this.root.appendChild(this.current.el);
    this.renew();
  }
  /** Restart in a new version when the title screen is showing: that is where a restart ends up anyway. */
  renew(): void {
    if (!this.update.ready || this.stack.length !== 1) return;
    this.store.flush();
    this.update.restart();
  }
  open(f: Factory): void {
    this.stack.push(f);
    this.show(f);
  }
  /** Replace the top screen, e.g. next level instead of this one. */
  swap(f: Factory): void {
    this.stack.pop();
    this.open(f);
  }
  /** Back to the first screen, then open others on top. */
  reset(...fs: Factory[]): void {
    this.stack.length = 1;
    for (const f of fs) this.stack.push(f);
    this.show(this.stack[this.stack.length - 1]!);
  }
  refresh(): void {
    this.show(this.stack[this.stack.length - 1]!);
  }
  back(): boolean {
    if (this.current?.back?.()) return true;
    if (this.stack.length < 2) return false;
    this.stack.pop();
    this.show(this.stack[this.stack.length - 1]!);
    return true;
  }
  toast(text: string, ms = 2200): void {
    this.toastEl?.remove();
    clearTimeout(this.toastTimer);
    this.toastEl = h('div.toast', { role: 'status' }, text);
    this.root.appendChild(this.toastEl);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl?.remove();
      this.toastEl = null;
    }, ms);
  }
  applySettings(setPalette: (safe: boolean) => void): void {
    const s = this.store.data.settings;
    this.sound.on = s.sound;
    this.sound.ambient = s.ambient;
    this.sound.haptics = s.haptics;
    this.scene.reduced = s.calm || matchMedia('(prefers-reduced-motion: reduce)').matches;
    setPalette(s.palette);
    const c = document.documentElement.classList;
    c.toggle('safe', s.palette);
    c.toggle('large', s.large);
    c.toggle('calm', this.scene.reduced);
  }
}
