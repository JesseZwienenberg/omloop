import './ui/style.css';
import { Sound } from './audio/sound';
import { Store } from './game/save';
import { setPalette } from './render/palette';
import { Scene } from './render/scene';
import { App } from './ui/app';
import { levelById } from './content/levels';
import { home, openLevel } from './ui/screens';
import { Update } from './ui/update';
import { worldScreen } from './world/play';

async function start(): Promise<void> {
  const update = new Update();
  const store = new Store();
  const scene = new Scene();
  const sound = new Sound();
  await Promise.all([scene.init(document.getElementById('stage')!), document.fonts.load('700 20px Anybody'), document.fonts.load('500 16px Mona')]);
  const app = new App(scene, sound, store, document.getElementById('ui')!, update);
  app.applySettings(setPalette);
  addEventListener('pointerdown', () => sound.wake(), { capture: true });
  app.open(home(app));
  const resume = update.resume();
  if (resume === 'world') app.open(worldScreen(app));
  const level = levelById(resume ?? '');
  if (level) openLevel(app, level);
  document.getElementById('boot')?.remove();
  if (import.meta.env.DEV || location.hash === '#test') Object.assign(window, { omloop: app });
  if ('serviceWorker' in navigator && import.meta.env.PROD) update.watch('./sw.js');
}

start().catch((e: unknown) => {
  const b = document.getElementById('boot');
  if (b) b.textContent = 'OMLOOP needs WebGL to draw. Please try a recent version of Chrome.';
  console.error(e);
});
