import { anatomy, type Anatomy } from '../content/anatomy';
import type { Sport } from '../sim/types';

const sm = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Small movements of the whole body. Everything on it, body, vessels, organs and cells, passes
 * through the same function, so the network stays glued to the athlete.
 */
export class Warp {
  x = 0;
  y = 0;
  private breath = 0;
  private stride = 0;
  private amp = 0;
  private an: Anatomy = anatomy('run');
  private sport: Sport = 'run';

  set(sport: Sport, breath: number, stride: number, amp: number): void {
    if (sport !== this.sport) {
      this.sport = sport;
      this.an = anatomy(sport);
    }
    this.breath = breath;
    this.stride = stride;
    this.amp = amp;
  }

  at(px: number, py: number): void {
    let x = px;
    let y = py;
    const { amp, stride } = this;
    const chest = sm(28, 46, py) * (1 - sm(58, 78, py)) * (1 - sm(16, 24, Math.abs(px)));
    x += px * chest * this.breath * 0.028;
    y -= chest * this.breath * 0.35;
    if (amp > 0.001) {
      const s = Math.sin(stride);
      const side = px > 0 ? 1 : -1;
      const swim = this.sport === 'swim';
      const leg = sm(92, 116, py) * sm(1, 7, Math.abs(px));
      const lift = s * side * amp;
      y -= leg * (py - 92) * 0.034 * (swim ? 0.35 : 1) * (lift + amp * 0.3);
      x += leg * side * lift * (swim ? 1.6 : 0.5);
      const sh = px > 0 ? this.an.shoulderR : this.an.shoulderL;
      const arm = sm(15.5, 25, Math.abs(px)) * (swim ? 1 - sm(38, 48, py) : 1 - sm(92, 100, py)) * (swim ? 1 : sm(26, 40, py) + (px > 0 && this.sport === 'padel' ? 1 - sm(26, 40, py) : 0));
      if (arm > 0) {
        const a = arm * amp * (swim ? 0.1 : 0.055) * (swim ? s * side : -s * side) * side;
        const dx = x - sh[0];
        const dy = y - sh[1];
        const c = Math.cos(a);
        const n = Math.sin(a);
        x = sh[0] + dx * c - dy * n;
        y = sh[1] + dx * n + dy * c;
      }
      x += s * amp * 0.5 * (1 - py / 190);
      y += Math.abs(Math.cos(stride)) * amp * 0.45 * (1 - sm(120, 176, py));
    }
    this.x = x;
    this.y = y;
  }
}
