# OMLOOP

A strategy game about building the bloodstream of a whole body. Draw lines, branch them with junctions and make them
thicker, so that every part gets enough blood. It starts with one leg, grows to a whole body and then goes deeper: every
organ can be opened, with a network of its own inside. The blood flows while you draw.

The first version of the game, 21 levels with a physiological simulation and a Start button, is still there as Classic.

It is an installable web app that works offline. There is no account, no server, no tracking and nothing to pay for.

## Run it

You need Node 22 or newer.

```sh
npm ci
npm run dev        # development server, also reachable from a phone on the same Wi-Fi
npm run build      # type check and production build in dist/
npm run preview    # serve dist/ on http://localhost:4173
```

## Test it

```sh
npm test           # golden tests, conservation, determinism, diagnosis, editor, saves, all 21 levels
npm run bot        # rebalance everything: writes BALANCE.md, medal targets and tests/solutions.json (about 15 minutes)
npm run e2e        # plays the game by touch in a phone-sized Chrome; needs `npm run preview` in another terminal
npm run e2e -- 7   # only level 7; `-- app` checks the modes, saves and offline; `-- --w=360` uses a small phone
```

The first time, `npm run e2e` needs a browser: `npx playwright install chromium`.

## Put it on your phone

1. Create an empty repository on GitHub, for example `omloop`. A free account needs it to be public for Pages.
2. In this folder:
   ```sh
   git remote add origin https://github.com/YOUR-NAME/omloop.git
   git push -u origin main
   ```
3. On GitHub, open **Settings → Pages** and set **Source** to **GitHub Actions**. If the first run failed because
   Pages was still off, open **Actions**, pick the run and choose **Re-run all jobs**.
4. After a minute or two the game is at `https://YOUR-NAME.github.io/omloop/`.
5. Open that address in Chrome on your Android phone. Open the menu (⋮), choose **Add to Home screen**, then **Install**.
6. Start it once while online. From then on it also works in aeroplane mode.

An update is another `git push`. The phone fetches it when you open the game online, and restarts into it on the title screen or between two levels.

Progress lives on the phone. Use **Settings → Export** in the game before you clear Chrome's data or change phones.

## How it is built

| Folder | What it does |
|---|---|
| `src/sim/` | The physiology. Pure, deterministic TypeScript with a fixed 1/30 s step. Never touches the browser. |
| `src/world/` | The big body: its map (`places.ts`), the rules (`network.ts`), lessons, days and energy (`days.ts`), hints (`coach.ts`), drawing and play screen. |
| `src/content/` | Levels, lessons, anatomy, texts, training and medal targets as typed data. Rename events in `levels.ts`. |
| `src/game/` | Editor model, saves, share codes, Endless and daily generators, codex. |
| `src/render/` | PixiJS scene and shaders. Only reads simulation snapshots. |
| `src/ui/`, `src/audio/` | Plain DOM screens and synthesised sound. |
| `tools/` | The balancing bot, icon generator and touch playtest. |

`DECISIONS.md` explains the choices that the brief left open. `BALANCE.md` is the bot's report.

Fonts: Anybody and Mona Sans, both under the SIL Open Font License.
