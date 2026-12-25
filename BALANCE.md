# Balance report

Written by `npm run bot`. The bot plays without upgrades. It starts from sensible layouts, hill-climbs over vessel
sizes, valves and rule values, and judges every design with a full simulated run at the game's own time step.

**5 level(s) need attention: Two Legs (lesson can be ignored); Warm-Up (lesson can be ignored); Second-Hand Blood (time and energy share a network); Rally (time and energy share a network, time and vessels share a network); The Match (lesson can be ignored, only 18/20 seeds completed)**

## 1. Every level is solvable, and the three goals want different networks

Vessel sizes are listed in drawing order. Time is the event clock, energy is heart work, vessels is blood held.

| # | Level | Limit | Fastest | Most efficient | Smallest |
|---|---|---|---|---|---|
| 1 | First Beat | 7:00 | 3:20 · `44` | 0.18 kJ · `11` | 45 mL · `11` |
| 2 | Two Legs | 11:40 | 7:09 · `877778` | 1.22 kJ · `999889` | 286 mL · `644556` |
| 3 | Uphill | 15:00 | 8:25 · `877778` | 1.45 kJ · `988889` | 268 mL · `655446` |
| 4 | The Long Walk | 25:00 | 16:51 · `8777781111` | 1.96 kJ · `9998894654` | 260 mL · `5334461111` |
| 5 | Warm-Up | 11:00 | 9:14 · `97777811` | 1.80 kJ · `99999912` | 434 mL · `75566711` |
| 6 | Overheating | 45:00 | 28:02 · `97777445566911` | 5.71 kJ · `99988555566911` | 405 mL · `75555332255611` |
| 7 | Second-Hand Blood | 48:20 | 34:28 · `87777555555811` | 6.69 kJ · `87777555555811` | 421 mL · `75555334444711` |
| 8 | 5K | 45:00 | 22:06 · `8777781112212211` | 3.65 kJ · `999887755779114531` | 322 mL · `644551111445111111` |
| 9 | Sprint | 8:40 | 6:59 · `977779111123` | 1.29 kJ · `999889317656` | 414 mL · `755557111111` |
| 10 | After Lunch | 22:30 | 16:27 · `8666671143` | 2.42 kJ · `9667784174` | 377 mL · `7444471143` |
| 11 | Rally | 19:10 | 16:42 · `7776671144` | 2.65 kJ · `7776691144` | 468 mL · `7556671144` |
| 12 | Long Deuce | 31:40 | 26:27 · `866664433557112245` | 4.21 kJ · `866775533558113345` | 440 mL · `755551122447111144` |
| 13 | The Match | 55:00 | 45:01 · `866663344558113244` | 7.20 kJ · `877776655559115444` | 517 mL · `833552233557111145` |
| 14 | Arms First | 24:10 | 16:19 · `75555611866668` | 3.72 kJ · `75555711877778` | 650 mL · `55544611766557` |
| 15 | Cold Water | 58:20 | 30:07 · `76666552255711766668` | 5.21 kJ · `87777332255911977788` | 490 mL · `64444112255411551415` |
| 16 | Hold Your Breath | 25:00 | 18:18 · `6554461122877778` | 4.01 kJ · `8665562145997778` | 560 mL · `5553351111756555` |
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
| 2 | Two Legs | 7:15 / 8:04 | 1.25 / 1.5 | 345 / 408 |
| 3 | Uphill | 8:36 / 8:34 | 1.55 / 1.54 | 345 / 344 |
| 4 | The Long Walk | 17:16 / 17:12 | 2.90 / 2.57 | 405 / 404 |
| 5 | Warm-Up | 10:48 / 9:35 | 2.29 / 1.95 | 745 / 557 |
| 6 | Overheating | 44:04 / 31:26 | 9.98 / 6.68 | 664 / 503 |
| 7 | Second-Hand Blood | fails / 37:15 | fails / 7.47 | fails / 463 |
| 8 | 5K | 29:05 / 26:41 | 6.24 / 5.02 | 786 / 462 |
| 9 | Sprint | 8:25 / 7:20 | 1.72 / 1.45 | 923 / 543 |
| 10 | After Lunch | fails / 17:40 | fails / 2.81 | fails / 455 |
| 11 | Rally | fails / 17:13 | fails / 2.82 | fails / 496 |
| 12 | Long Deuce | fails / 27:30 | fails / 4.49 | fails / 480 |
| 13 | The Match | fails / 47:01 | fails / 7.77 | fails / 564 |
| 14 | Arms First | fails / 17:54 | fails / 3.96 | fails / 718 |
| 15 | Cold Water | 33:58 / 33:50 | 7.69 / 7.03 | 734 / 651 |
| 16 | Hold Your Breath | 22:34 / 19:39 | 5.24 / 4.52 | 947 / 679 |
| 17 | 1500 m | fails / 51:02 | fails / 10.89 | fails / 660 |
| 18 | Sled | fails / 6:11 | fails / 1.31 | fails / 551 |
| 19 | Full Body | 11:04 / 11:02 | 2.10 / 2.09 | 637 / 433 |
| 20 | Compromised Running | 10:07 / 10:05 | 1.50 / 1.5 | 632 / 475 |
| 21 | Hyrox | 96:08 / 70:16 | 20.14 / 11.86 | 790 / 475 |

## 3. Ignoring the lesson fails or costs time

The bot optimises everything else, so this is the best anyone can do while ignoring the lesson. The bar is 2% slower or a failed level.

| # | Level | Ignored lesson | Result |
|---|---|---|---|
| 2 | Two Legs | trunk as narrow as its branches | 1.5% slower |
| 3 | Uphill | everything as wide as possible | fails |
| 4 | The Long Walk | no supply for brain and heart muscle | fails |
| 5 | Warm-Up | legs fully open from the start | 1.6% slower |
| 6 | Overheating | no skin | fails |
| 7 | Second-Hand Blood | skin fed with fresh blood | fails |
| 8 | 5K | all valves open | 3.9% slower |
| 9 | Sprint | no blood to the liver | 2.8% slower |
| 10 | After Lunch | all valves open all the time | 2.7% slower |
| 11 | Rally | a fixed plan, no reflexes | 3.9% slower |
| 12 | Long Deuce | a fixed plan, no reflexes | 3.3% slower |
| 13 | The Match | a fixed plan, no reflexes | 1.7% slower |
| 14 | Arms First | one width everywhere, as for a runner | fails |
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
| 2 | Two Legs | 9:38 / 8:04 / 7:14 | 1.97 / 1.5 / 1.24 | 621 / 408 / 289 |
| 3 | Uphill | 12:03 / 8:34 / 8:31 | 2.52 / 1.54 / 1.47 | 585 / 344 / 271 |
| 4 | The Long Walk | 21:20 / 17:12 / 17:01 | 3.62 / 2.57 / 1.98 | 694 / 404 / 263 |
| 5 | Warm-Up | 10:13 / 9:35 / 9:20 | 2.19 / 1.95 / 1.82 | 773 / 557 / 439 |
| 6 | Overheating | 37:22 / 31:26 / 28:20 | 8.39 / 6.68 / 5.77 | 675 / 503 / 409 |
| 7 | Second-Hand Blood | 42:06 / 37:15 / 34:49 | 8.82 / 7.47 / 6.76 | 537 / 463 / 426 |
| 8 | 5K | 34:42 / 26:41 / 22:20 | 7.41 / 5.02 / 3.69 | 706 / 462 / 326 |
| 9 | Sprint | 7:55 / 7:20 / 7:04 | 1.73 / 1.45 / 1.31 | 769 / 543 / 418 |
| 10 | After Lunch | 19:47 / 17:40 / 16:38 | 3.48 / 2.81 / 2.45 | 589 / 455 / 382 |
| 11 | Rally | 18:04 / 17:13 / 17:03 | 3.1 / 2.82 / 2.71 | 545 / 496 / 477 |
| 12 | Long Deuce | 29:20 / 27:30 / 27:00 | 4.97 / 4.49 / 4.3 | 549 / 480 / 449 |
| 13 | The Match | 50:31 / 47:01 / 45:56 | 8.76 / 7.77 / 7.35 | 646 / 564 / 528 |
| 14 | Arms First | 20:39 / 17:54 / 16:29 | 4.36 / 3.96 / 3.76 | 835 / 718 / 657 |
| 15 | Cold Water | 45:39 / 33:50 / 30:26 | 10.2 / 7.03 / 5.27 | 932 / 651 / 495 |
| 16 | Hold Your Breath | 21:59 / 19:39 / 18:29 | 5.41 / 4.52 / 4.06 | 887 / 679 / 566 |
| 17 | 1500 m | 54:58 / 51:02 / 49:17 | 12.35 / 10.89 / 10.15 | 761 / 660 / 608 |
| 18 | Sled | 6:33 / 6:11 / 6:02 | 1.46 / 1.31 / 1.24 | 688 / 551 / 477 |
| 19 | Full Body | 13:56 / 11:02 / 9:40 | 2.98 / 2.09 / 1.67 | 650 / 433 / 313 |
| 20 | Compromised Running | 12:22 / 10:05 / 9:13 | 2.25 / 1.5 / 1.18 | 770 / 475 / 309 |
| 21 | Hyrox | 87:39 / 70:16 / 60:57 | 16.83 / 11.86 / 9.12 | 714 / 475 / 342 |

## 5. Random levels are fair

The fastest design, trained on 4 seeds, played on 20 seeds it has never seen.

| # | Level | Completed | Fastest | Slowest |
|---|---|---|---|---|
| 11 | Rally | 20 / 20 | 16:34 | 17:08 |
| 12 | Long Deuce | 20 / 20 | 26:00 | 26:56 |
| 13 | The Match | 18 / 20 | 44:42 | 45:41 |
