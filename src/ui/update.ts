const RESUME = 'omloop.resume';
/** How often a game that stays open asks for a new version. */
const EVERY = 15 * 60_000;

/**
 * Moves an open game to a new version by itself. The service worker downloads it in the background; the
 * game then restarts at a moment when nothing is going on: on the title screen, or between two levels.
 */
export class Update {
  ready = false;
  private asked = 0;

  /** Called when a new version is ready, to restart at once if that disturbs nothing. */
  idle: () => void = () => {};

  /** Make this before anything slow: the browser looks for a new version as soon as the page loads. */
  constructor() {
    if (!('serviceWorker' in navigator)) return;
    let sw: ServiceWorkerContainer;
    try {
      sw = navigator.serviceWorker;
    } catch {
      return; // embedded in a page that does not allow it
    }
    // on the very first visit the worker takes over too, but the page already is the newest version
    let first = !sw.controller;
    sw.addEventListener('controllerchange', () => {
      if (!first) {
        this.ready = true;
        this.idle();
      }
      first = false;
    });
  }
  watch(url: string): void {
    this.asked = Date.now();
    let sw: ServiceWorkerContainer;
    try {
      sw = navigator.serviceWorker;
    } catch {
      return;
    }
    void sw.register(url).then((r) => {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden || Date.now() - this.asked < EVERY) return;
        this.asked = Date.now();
        void r.update().catch(() => undefined);
      });
    }).catch(() => undefined);
  }
  /** Load the new version, and go on in this level if there is one. */
  restart(level?: string): void {
    try {
      if (level) sessionStorage.setItem(RESUME, level);
    } catch { /* starts on the title screen instead */ }
    location.reload();
  }
  /** The level to go on in after a restart. Only answers once. */
  resume(): string | null {
    try {
      const id = sessionStorage.getItem(RESUME);
      sessionStorage.removeItem(RESUME);
      return id;
    } catch {
      return null;
    }
  }
}
