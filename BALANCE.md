# Balance report

Written by `npm run bot`. The bot plays without upgrades. It starts from sensible layouts, hill-climbs over vessel
sizes, valves and rule values, and judges every design with a full simulated run at the game's own time step.

**All checks pass on all 21 levels.**

## 1. Every level is solvable, and the three goals want different networks

Vessel sizes are listed in drawing order. Time is the event clock, energy is heart work, vessels is blood held.

| # | Level | Limit | Fastest | Most efficient | Smallest |
|---|---|---|---|---|---|
| 1 | First Beat | 7:00 | 3:20 · `44` | 0.18 kJ · `11` | 45 mL · `11` |
| 2 | Two Legs | 16:00 | 7:19 · `877778` | 1.24 kJ · `988889` | 223 mL · `555445` |
| 3 | Uphill | 15:00 | 8:49 · `866778` | 1.52 kJ · `977779` | 284 mL · `644447` |
| 4 | The Long Walk | 25:00 | 16:49 · `8777781114` | 1.96 kJ · `9998894468` | 260 mL · `5334461111` |
| 5 | Warm-Up | 14:20 | 10:37 · `87777821` | 1.80 kJ · `98888989` | 315 mL · `64455611` |
| 6 | Overheating | 45:00 | 28:02 · `97777445566911` | 5.71 kJ · `99988555566911` | 405 mL · `75555332255611` |
| 7 | Second-Hand Blood | 48:20 | 37:18 · `87777555566811` | 7.24 kJ · `98888556666911` | 411 mL · `75555223355611` |
| 8 | 5K | 45:00 | 22:06 · `8777781112212211` | 3.65 kJ · `999887755779114531` | 322 mL · `644551111445111111` |
| 9 | Sprint | 8:40 | 6:59 · `977779111123` | 1.29 kJ · `999889317656` | 414 mL · `755557111111` |
| 10 | After Lunch | 22:30 | 16:06 · `8666681143` | 2.40 kJ · `9886684177` | 383 mL · `6335571155` |
| 11 | Rally | 20:50 | 14:36 · `8667781143` | 2.31 kJ · `8777794165` | 406 mL · `7446651144` |
| 12 | Long Deuce | 31:40 | 24:10 · `877774444558112244` | 3.95 kJ · `877885566558114367` | 430 mL · `655551133556111145` |
| 13 | The Match | 55:00 | 45:12 · `877663344558113334` | 7.41 kJ · `877774444558113334` | 432 mL · `755441122447111144` |
| 14 | Arms First | 24:10 | 15:23 · `75555611876678` | 3.13 kJ · `87766821968779` | 450 mL · `53344511554445` |
| 15 | Cold Water | 58:20 | 30:07 · `76666552255711766668` | 5.21 kJ · `87777332255911977788` | 490 mL · `64444112255411551415` |
| 16 | Hold Your Breath | 25:00 | 18:17 · `6554461122877778` | 4.10 kJ · `6665566136978769` | 527 mL · `5444451111655555` |
| 17 | 1500 m | 60:00 | 48:47 · `655446112333117656671111` | 10.05 kJ · `755556113334227666671111` | 602 mL · `544446111122116454461111` |
| 18 | Sled | 7:00 | 5:58 · `877778111255` | 1.22 kJ · `988779111265` | 471 mL · `766666111134` |
| 19 | Full Body | 17:30 | 9:34 · `7666671111435445` | 1.65 kJ · `7776681544646585` | 309 mL · `5334451111112212` |
| 20 | Compromised Running | 15:00 | 9:07 · `8777781143443121` | 1.16 kJ · `9888896363454352` | 305 mL · `5444451111111111` |
| 21 | Hyrox | 110:00 | 60:20 · `866665566558112121423333` | 9.02 kJ · `966664499559111121323333` | 338 mL · `633331111335111111111111` |

## 2. One width everywhere does not earn gold (from level 3)

Best result of any network with a single size, using the best valves and rules found, against the gold target.

| # | Level | Time: uniform / gold | Energy: uniform / gold | Vessels: uniform / gold |
|---|---|---|---|---|
| 1 | First Beat | 3:20 / 4:04 | 0.18 / 0.22 | 45 / 62 |
| 2 | Two Legs | 7:31 / 9:03 | 1.32 / 1.69 | 244 / 348 |
| 3 | Uphill | 9:02 / 9:00 | 1.55 / 1.55 | 345 / 344 |
| 4 | The Long Walk | 17:15 / 17:12 | 2.90 / 2.55 | 405 / 404 |
| 5 | Warm-Up | 11:43 / 11:22 | 2.32 / 2.06 | 527 / 503 |
| 6 | Overheating | 44:04 / 31:26 | 9.98 / 6.68 | 664 / 503 |
| 7 | Second-Hand Blood | fails / 39:31 | fails / 8 | fails / 503 |
| 8 | 5K | 29:05 / 26:41 | 6.24 / 5.02 | 786 / 462 |
| 9 | Sprint | 8:25 / 7:20 | 1.72 / 1.45 | 923 / 543 |
| 10 | After Lunch | fails / 17:24 | fails / 2.81 | fails / 466 |
| 11 | Rally | fails / 15:51 | fails / 2.65 | fails / 479 |
| 12 | Long Deuce | fails / 25:41 | fails / 4.31 | fails / 503 |
| 13 | The Match | fails / 47:10 | fails / 7.95 | fails / 477 |
| 14 | Arms First | 17:31 / 17:09 | 3.35 / 3.34 | 637 / 618 |
| 15 | Cold Water | 33:58 / 33:50 | 7.69 / 7.03 | 734 / 651 |
| 16 | Hold Your Breath | 22:21 / 19:38 | 5.19 / 4.6 | 947 / 652 |
| 17 | 1500 m | fails / 51:02 | fails / 10.89 | fails / 660 |
| 18 | Sled | fails / 6:11 | fails / 1.31 | fails / 551 |
| 19 | Full Body | 11:04 / 11:02 | 2.10 / 2.09 | 637 / 433 |
| 20 | Compromised Running | 10:07 / 10:05 | 1.50 / 1.5 | 632 / 475 |
| 21 | Hyrox | 96:08 / 70:16 | 20.14 / 11.86 | 790 / 475 |

## 3. Ignoring the lesson fails or costs time

The bot optimises everything else, so this is the best anyone can do while ignoring the lesson. The bar is 2% slower or a failed level.

| # | Level | Ignored lesson | Result |
|---|---|---|---|
| 2 | Two Legs | trunk as narrow as its branches | 2.9% slower |
| 3 | Uphill | everything as wide as possible | fails |
| 4 | The Long Walk | no supply for brain and heart muscle | fails |
| 5 | Warm-Up | legs fully open from the start | 2.7% slower |
| 6 | Overheating | no skin | fails |
| 7 | Second-Hand Blood | skin fed with fresh blood | 10.0% slower |
| 8 | 5K | all valves open | 3.9% slower |
| 9 | Sprint | no blood to the liver | 2.8% slower |
| 10 | After Lunch | all valves open all the time | 4.9% slower |
| 11 | Rally | a fixed plan, no reflexes | 4.4% slower |
| 12 | Long Deuce | a fixed plan, no reflexes | 3.7% slower |
| 13 | The Match | a fixed plan, no reflexes | 3.0% slower |
| 14 | Arms First | one width everywhere, as for a runner | 13.2% slower |
| 15 | Cold Water | skin open in the water | 4.5% slower |
| 16 | Hold Your Breath | brain on the thinnest vessels | fails |
| 17 | 1500 m | no blood to liver and gut | fails |
| 18 | Sled | everything wide | fails |
| 19 | Full Body | all valves open | 5.9% slower |
| 20 | Compromised Running | no blood to the liver and idle arms | 4.9% slower |
| 21 | Hyrox | all valves open | 3.9% slower |

## 4. Medal targets

Bronze is finishing within the limit. Elite is the bot's best plus 1% (2% where chance plays a part).

| # | Level | Time S / G / E | Energy S / G / E (kJ) | Vessels S / G / E (mL) |
|---|---|---|---|---|
| 1 | First Beat | 5:21 / 4:04 / 3:22 | 0.3 / 0.22 / 0.18 | 90 / 62 / 46 |
| 2 | Two Legs | 12:06 / 9:03 / 7:24 | 2.45 / 1.69 / 1.26 | 565 / 348 / 226 |
| 3 | Uphill | 12:14 / 9:00 / 8:55 | 2.52 / 1.55 / 1.54 | 526 / 344 / 288 |
| 4 | The Long Walk | 21:20 / 17:12 / 17:00 | 3.56 / 2.55 / 1.98 | 693 / 404 / 263 |
| 5 | Warm-Up | 12:40 / 11:22 / 10:44 | 2.52 / 2.06 / 1.82 | 830 / 503 / 319 |
| 6 | Overheating | 37:22 / 31:26 / 28:20 | 8.39 / 6.68 / 5.77 | 675 / 503 / 409 |
| 7 | Second-Hand Blood | 43:22 / 39:31 / 37:41 | 9.32 / 8 / 7.32 | 664 / 503 / 416 |
| 8 | 5K | 34:42 / 26:41 / 22:20 | 7.41 / 5.02 / 3.69 | 706 / 462 / 326 |
| 9 | Sprint | 7:55 / 7:20 / 7:04 | 1.73 / 1.45 / 1.31 | 769 / 543 / 418 |
| 10 | After Lunch | 19:38 / 17:24 / 16:17 | 3.5 / 2.81 / 2.43 | 609 / 466 / 387 |
| 11 | Rally | 18:02 / 15:51 / 14:54 | 3.22 / 2.65 / 2.36 | 605 / 479 / 415 |
| 12 | Long Deuce | 28:18 / 25:41 / 24:40 | 4.94 / 4.31 / 4.03 | 630 / 503 / 439 |
| 13 | The Match | 50:36 / 47:10 / 46:07 | 8.9 / 7.95 / 7.56 | 555 / 477 / 441 |
| 14 | Arms First | 20:13 / 17:09 / 15:33 | 4.86 / 3.34 / 3.17 | 910 / 618 / 455 |
| 15 | Cold Water | 45:39 / 33:50 / 30:26 | 10.2 / 7.03 / 5.27 | 932 / 651 / 495 |
| 16 | Hold Your Breath | 21:59 / 19:38 / 18:29 | 5.47 / 4.6 / 4.14 | 870 / 652 / 533 |
| 17 | 1500 m | 54:58 / 51:02 / 49:17 | 12.35 / 10.89 / 10.15 | 761 / 660 / 608 |
| 18 | Sled | 6:33 / 6:11 / 6:02 | 1.46 / 1.31 / 1.24 | 688 / 551 / 477 |
| 19 | Full Body | 13:56 / 11:02 / 9:40 | 2.98 / 2.09 / 1.67 | 650 / 433 / 313 |
| 20 | Compromised Running | 12:22 / 10:05 / 9:13 | 2.25 / 1.5 / 1.18 | 770 / 475 / 309 |
| 21 | Hyrox | 87:39 / 70:16 / 60:57 | 16.83 / 11.86 / 9.12 | 714 / 475 / 342 |

## 5. Random levels are fair

The fastest design, trained on 4 seeds, played on 20 seeds it has never seen.

| # | Level | Completed | Fastest | Slowest |
|---|---|---|---|---|
| 11 | Rally | 20 / 20 | 14:33 | 14:38 |
| 12 | Long Deuce | 20 / 20 | 24:02 | 24:19 |
| 13 | The Match | 20 / 20 | 44:55 | 45:46 |
