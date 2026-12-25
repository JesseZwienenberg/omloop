# Decisions

Choices made while building, and why. The physics of the brief is implemented as written; everything below is around it.

## The big body

- Jesse liked the networks, junctions and thickness of the first version, but could not see why something failed. So the
  big body has no Start button and no hidden simulation: what you see while you draw is all there is.
- **One rule.** A line carries at most what its size allows, and blood is shared fairly. A line that holds others back turns
  orange. Thicker always carries more; it only costs more vessel. The way back to the heart draws itself.
- **Three resources, one at a time.** Vessel from the first lesson, the heart's limit and energy from the first Monday.
- **Nobody gets stuck.** There is no way to lose. A day that is not fully fed still pays, only less.
- **Hints are worked out from the network as it is**, never from a script, so any order and any detour gets the right hint.
- **Deeper is the same game.** An opened organ is a zone like a leg. It needs more blood than before, so growth inside asks for
  thicker lines all the way back to the heart. Copying a finished organ keeps a large body from becoming a chore.
- Only the zone you look into is drawn live. The rest, over a thousand lines in the end, sits in one buffer.
- A test plays ten weeks with a simple bot, to keep prices and rewards in balance.

## Simulation

- **One solve, all flows.** The network is linear, so it is solved once for a pressure difference of 1 and scaled by `Pa − Pv`.
  It is only solved again when a valve or muscle opening changes. The heart and `Va` are integrated implicitly.
- **The steady state is exact.** The editor preview, the bottleneck finder, the diagnosis and the bot share one steady solver:
  one linear solve, one bisection for pressure and one sweep from high to low pressure for oxygen, lactate and warmth.
- **Slow stores never distort blood concentrations.** `timeScale` speeds up heat, fuel, lactate stores and distance only.
- **Lactate** leaves a muscle in proportion to the flow through it, so poor flow raises the level inside the muscle.
  60% of missing oxygen turns into lactate. Heart, liver, idle muscles and a small general clearance burn it.
- **Fuel** is one tank for the whole body. The liver and gut slow its use down if they get blood.
- **Power** covers up to half of missing oxygen anaerobically while the muscle is fresh. Pace never drops below 20%, so a weak network is slow, not stuck.
- **Heat only counts when there is skin to lose it.** In events without skin organs the core stays constant. Otherwise every early level would secretly be about heat.
- **Skin cools using core temperature**, as in the brief. The heat lens shows how warm the blood in each vessel is, for insight only.
- The heart muscle's need follows heart rate and pressure and equals the brief's 0.10 L/min at 180 bpm and 100 mmHg.
- `effort` maps to heart rate as `65 + 120 × effort^0.85`, with a 5 s lag unless a level says otherwise.

## Levels

- Bodies are about 180 cm tall and paths are shorter than in the golden test, so events ask for more than "hard running" and
  many levels use a larger fixed volume than 2.6 L. The bar still adds up to 5.0 L. Only level data changed, never the physics.
- Padel levels open the gut 2.6 times wider after a meal. Without that a reflex barely beats a fixed plan.
- Some phases weigh muscle groups differently, for example legs in wall balls. Otherwise "choose" would have no right answer.
- In random events the total work and rest are the same for every seed; only the split differs. That keeps scores comparable.
- Levels with random rallies give the plan one setting for the whole event, so anticipation is impossible.
- A level is complete when it is finished within its limit with its goal met. The run itself is never cut short for being slow.
- Bronze for energy and vessels is simply finishing. Elite is the bot's best plus 1% (2% with chance).

## Drawing and interface

- Left and right are as seen on the screen.
- Holding a vessel bends it; holding or selecting a junction moves it. A quick drag always draws, so nothing moves by accident.
- Starting another line while the way back is suggested accepts the suggestion, unless you start at that outlet yourself.
- Blood is the only saturated colour on the screen. Buttons and text are bone white, nerves are gold, trouble is amber and red with an icon.
- Nothing on the play screen glows for decoration. Vessels are solid tubes, blood cells are small dots inside them, and the body stays in the background.
  A vessel that is selected or pointed at gets one thin outline and is drawn on top; the others fade a little.
- A stroke starts straight from its port, even when the finger lands beside it, so it leaves no hook there.
- Size numerals are set in a variable font that gets wider with the vessel.
- In the pressure, oxygen and heat lenses the number in a ring belongs to the lens. The ring itself always shows the need.
- The skin's ring shows the heat balance, because its oxygen need is close to nothing.

## Lessons

- Levels 1 to 4 are guided. The card says one thing to do now, and the scene lights up the dot, line or vessel it is about.
- A lesson has no memory of where it was. The current step is the first one that is not true yet, so undo, detours and
  networks drawn in another way all end up at the right sentence. Nothing is locked: Start always works.
- “Fast enough” is not a guess. The lesson runs the real event with the network in the background.
- Controls appear when they are explained: the blood bar in level 3, phases, lenses and vitals in level 4.
- In a lesson every line runs between the heart and an organ, organs without a step yet stay out of sight, and the dots
  that are asked for catch the finger from further away. A failed line is explained on the card, and a vessel that hangs
  on nothing is pointed out before anything else.
- There is no magnifier while drawing. It hid more of the body than the finger did.
- Levels 3 and 4 start with the network of the level before, so they are about one new idea instead of redrawing.
- The lesson ends when the level is done with it. Levels finished before there were lessons still get theirs, until level 4
  is done. The menu can skip a lesson or bring it back.
- While a lesson asks for another width, the sheet shows what the change does: each leg and the finish time, before and now.

## Modes

- Endless starts with a ready-made network, limits total vessel volume and grows it by 35 mL per wave.
- The daily generator runs the same hill climber on the phone in a worker. If the bot cannot win, the event gets 8% easier until it can.
- Training has seven adaptations. Three can be active, four after the Swimming chapter. Any active one files the score under "Trained".
- Endless opens after level 8, Daily after level 8, Training after level 4. Sandbox is always open.

## Tech

- Saves are versioned JSON in `localStorage`, written shortly after each change and when the app is hidden.
- An open game moves to a new version by itself. The download runs in the background; the game restarts only on the title
  screen or between two levels, never inside a level, and goes on in the level that was opened.
- The service worker is a small hand-written file; the build fills in the file list and a content hash.
- Quality has four steps. When frames stay slow for a while, resolution and the number of blood cells drop one step.
