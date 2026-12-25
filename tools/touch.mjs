// Helpers that play the game with real touch events in a phone-sized Chrome.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

export async function phone({ url = 'http://localhost:4173/', width = 412, height = 915, sw = false, save = null, scale = 2 } = {}) {
  mkdirSync('shots', { recursive: true });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: scale, serviceWorkers: sw ? 'allow' : 'block' });
  if (save) await context.addInitScript((s) => { if (!localStorage.getItem('omloop.save')) localStorage.setItem('omloop.save', s); }, JSON.stringify(save));
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => {
    const t = m.text();
    if (['error', 'warning'].includes(m.type()) && !/GPU stall|registration blocked|GroupMarkerNotSet|too many errors/.test(t)) problems.push(`${m.type()}: ${t.slice(0, 300)}`);
  });
  page.on('pageerror', (e) => problems.push('pageerror: ' + (e.stack ?? e).toString().slice(0, 500)));
  const cdp = await context.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  await page.goto(url + '#test');
  await page.waitForFunction(() => !!window.omloop, null, { timeout: 30000 });
  await page.waitForTimeout(700);
  const play = `window.omloop.current`;
  const P = {
    browser, context, page, problems, touch,
    shot: (name) => page.screenshot({ path: `shots/${name}.png` }),
    // a real finger stays down for a moment; zero-length taps are sometimes dropped by Chrome
    tap: async (sel) => {
      const l = page.locator(sel).first();
      await l.waitFor({ timeout: 15000 });
      await l.scrollIntoViewIfNeeded();
      const b = await l.boundingBox();
      const at = [b.x + b.width / 2, b.y + b.height / 2];
      await touch('touchStart', [at]);
      await page.waitForTimeout(60);
      await touch('touchEnd', []);
      await page.waitForTimeout(260);
    },
    wait: (ms) => page.waitForTimeout(ms),
    screen: (p) => page.evaluate((q) => window.omloop.scene.toScreen(q), p),
    /** Port, junction or plain position in cm. */
    at: (n) => page.evaluate(([n, s]) => { const p = eval(s); return typeof n === 'string' ? p.editor.ports[n] ?? p.editor.design.nodes[n] : n; }, [n, play]),
    settle: () => page.waitForFunction(() => !window.omloop.scene.goal, null, { timeout: 8000 }).catch(() => {}),
    /** Draw a stroke through ports and world positions with one finger. */
    async draw(...path) {
      await P.settle();
      const pts = [];
      for (const n of path) pts.push(await P.screen(await P.at(n)));
      const way = [];
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        const k = Math.max(4, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 14));
        for (let j = 1; j <= k; j++) way.push([a[0] + (b[0] - a[0]) * j / k + (Math.random() - 0.5) * 2, a[1] + (b[1] - a[1]) * j / k + (Math.random() - 0.5) * 2]);
      }
      await touch('touchStart', [pts[0]]);
      for (const p of way) { await touch('touchMove', [p]); if (P.hook) await P.hook(); }
      await touch('touchEnd', []);
      await page.waitForTimeout(160);
    },
    async tapAt(n) {
      await P.settle();
      const [x, y] = await P.screen(await P.at(n));
      await touch('touchStart', [[x, y]]);
      await page.waitForTimeout(50);
      await touch('touchEnd', []);
      await page.waitForTimeout(220);
    },
    design: () => page.evaluate((s) => JSON.parse(JSON.stringify(eval(s).editor.design)), play),
    /** Tap a vessel in the middle and drag the size knob to n, all by touch. */
    async size(i, n) {
      const v = await page.evaluate(([i, s]) => { const p = eval(s); const v = p.editor.design.vessels[i]; const c = p.editor.curveOf(v); let best = c[c.length >> 1], far = -1; for (let k = 2; k < c.length - 2; k++) { let d = 99; for (const w of p.editor.design.vessels) if (w !== v) for (const q of p.editor.curveOf(w)) d = Math.min(d, Math.hypot(q[0] - c[k][0], q[1] - c[k][1])); for (const q of Object.values(p.editor.ports)) d = Math.min(d, Math.hypot(q[0] - c[k][0], q[1] - c[k][1]) * 0.9); for (const o of p.places) d = Math.min(d, Math.max(0, Math.hypot(o.c[0] - c[k][0], o.c[1] - c[k][1]) - o.r * 0.6)); if (d > far) { far = d; best = c[k]; } } return { id: v.id, at: best, short: c.length < 7 }; }, [i, play]);
      if (v.short) return ''; // a stub between two junctions is hard to hit, also for people
      await P.tapAt(v.at);
      const sel = await page.evaluate(() => window.omloop.scene.selected);
      if (sel !== v.id) return `wrong vessel ${sel} for ${v.id}`;
      await P.setSize(n);
      await P.tap('#done');
      return '';
    },
    async setSize(n) {
      const b = await page.locator('.sizer').boundingBox();
      const x = (k) => b.x + ((24 + ((k - 1) / 8) * 312) / 360) * b.width;
      const y = b.y + b.height / 2;
      const now = Number(await page.locator('.sizer').getAttribute('aria-valuenow'));
      await touch('touchStart', [[x(now), y]]);
      for (let k = now; k !== n; ) { k += Math.sign(n - k); await touch('touchMove', [[x(k), y]]); }
      await touch('touchEnd', []);
      await page.waitForTimeout(120);
    },
    async run(speed = 4) {
      await P.tap('#start');
      if (await page.locator('#x' + speed).count() === 0) return { blocked: await page.locator('.toast').textContent().catch(() => '') };
      await P.tap('#x' + speed);
      await page.waitForSelector('#result', { timeout: 240000 });
      await page.waitForTimeout(350);
      const r = page.locator('#result');
      return { done: await r.getAttribute('data-done') === 'true', fail: await r.getAttribute('data-fail'), title: await r.locator('h1').textContent(), text: await page.locator('#why-text').textContent(), medals: await page.locator('.score').evaluateAll((e) => e.map((x) => `${x.dataset.aim} ${x.querySelector('b').textContent} m${x.dataset.medal}`)) };
    },
    close: () => browser.close(),
  };
  return P;
}
