# BURN BY DAWN — The isometric view: parity (SPEC.md §11)

Part of `ART-ISO.md`, as authoritative as it, split off on 22 Dec 2026 to keep that file short
enough to read whole. The checklist of all the board is given to draw, and what the isometric
view makes of each. **Read it before adding a field to the `view` object in `main.js`.**

---

## Parity: every field of the view

The `view` object `main.js` builds (`deriveView`, `deriveTargeting`, `deriveDrop`). **104
fields**: 82 in the object as first made, 22 added after. The plan's "about 70" was low.
**A field added to `view` gets a row here in the same commit.**

*Phase* is when its drawing first works; the light and the animation of it may come later.
*Done* is `no` until it is seen working in the iso view. **Page** rows are words or numbers
the right page, the readout or a rollover prints: the board draws nothing for them, and they
need only the hover and selection to work (I2).

### On the ground

| Field | What it says | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `reachable` | where he can move | blue decal on each hex, one outline round the lot | I2 | yes |
| `dangerWash` | what going there would do | the same decal red (spotted) or green (breaks contact) | I2 | yes |
| `visionById` | what each enemy sees | his torch: a yellow pool on exactly those hexes, edged; strong for the hovered one | I2 | yes |
| `hoverEnemyNextArea` | what he sees next turn | dashed outline only | I3 | yes |
| `nextFacing` | each enemy's facing next turn | hollow dashed wedge on the ground at his feet | I3 | yes |
| `routes` | patrol routes | line on the ground with arrowheads | I2 | yes |
| `plan` | the hovered move | line along the hexes with the AP count on each, blue, red from the first hex he is spotted | I2 | yes |
| `planHidden` | a lesson bars this path | the plan is not drawn | I2 | no |
| `exfil` | the way out | green outlined ground | I2 | yes |
| `exfilShut` | the boat is not in | the outline dashed, red | I7 | no |
| `goOut` | time to go | the exfil's ground throbs green; GET OUT! on the sheet | I3 | yes |
| `blastArea` | a blast this turn | red ground | I2 | yes |
| `blastKillArea` | where it kills | stronger red inside it | I2 | yes |
| `blastPulse` | it goes off this turn | that red throbs | I3 | yes |
| `laterBlastArea` | a blast to come | faint red ground | I3 | yes |
| `previewBlastArea` | the hovered target's blast | faint preview ground | I3 | yes |
| `previewBlastKillArea` | where that would kill | stronger inside it | I3 | yes |
| `commandArea` | Holloway's orders reach | dashed outline, leader blue | I3 | yes |
| `commandCloseArea` | where they are strongest | finer dash inside it | I3 | yes |
| `swimArea` | the far bank he can swim to | dotted blue outline | I3 | yes |
| `targets` | legal targets while aiming | outlined hexes | I2 | yes |
| `throwPreview` | a stone's landing and earshot | pebble in a ring, shaded ground in earshot | I3 | yes |
| `printWatch` | snow where prints would be found | hatched ground | I7 | no |
| `prints` | tracks in the snow | boot prints pressed in the snow, fading by `strength` | I7 | no |
| `hoverTrail` | the hovered trail | its prints outlined, dashed | I7 | no |
| `bootHexes` | where this move leaves prints | a boot mark on each path hex | I7 | no |
| `highlightHex` | the hex a log line is about | outlined hex | I3 | yes |

### Pieces and things

| Field | What it says | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `hoverEnemy` | the enemy under the mouse | dashed red ring at his feet | I2 | yes |
| `hoverManId` | our man under the mouse | the same ring at his | I2 | yes |
| `aidTargetIds` | who can be aided or handed a charge | a target ring at each man's feet | I3 | yes |
| `hearsIds` | who would hear the stone | those enemies marked | I3 | yes |
| `train` | the goods train, car by car | a car to a hex, turned along the line, running between turns; wrecked cars thrown off it | I2 | yes |
| `boat` | the boat coming in | the boat, rowed in from where it was | I7 | no |
| `ghost` | the first move, shown | a pale figure of him walking a short path | I3 | yes |
| `hoverObjective` | the target under the mouse | its outline strengthened | I2 | yes |
| `chargedObjectiveIds` | every charge it needs is set | no empty charge points; ALL CHARGES SET on the sheet | I2 | yes |
| `winTargetIds` | what the win needs | the star by its name | I2 | yes |

### Markers and lettering, on the overlay sheet

| Field | What it says | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `risk` | the risk on each hex of the plan | pips over each hex, the cross where spotted, the pen note, the line from who sees him | I2 | yes |
| `landing` | a swim's far bank risk | the same pips there | I3 | yes |
| `coverAt` | the cover where the move ends | the shield | I2 | yes |
| `aim` | what he is aiming at | crosshair, or the red cross, red if it can be done, grey if not | I2 | yes |
| `strikes` | who he could strike now | the red disc by that enemy | I3 | yes |
| `firedOn` | who is about to be shot at | the throbbing crosshair over the man | I3 | yes |
| `alarmed` | who raised the alarm, and why | the "!" over him, with its rollover | I3 | yes |
| `cries` | what he called out | the bubble beside the "!" | I3 | yes |
| `swimMarks` | who could swim from here | the wave, full or faint | I3 | yes |
| `late` | who cannot reach the exfil in time | the red clock | I3 | yes |
| `searchHexes` | where the garrison will look | the dashed ring with its "?" | I3 | yes |
| `exfilLabel` | EXFIL, or BOAT · TURN n | the label | I2 | yes |
| `labels` | where names were placed by hand | never read here: a target's note is moved by `notes` in `data/iso/terrain-art.json` | I3 | yes |
| `speakers` | whose speech shows | the bubbles, tail to the man | I3 | yes |
| `manNotes` | words under a man | the pen: BREAK CONTACT!, GET CLEAR!, a lesson's line | I3 | yes |
| `getClear` | the way out of a blast | pen arrow to the nearest clear hex | I3 | yes |
| `hintRings` | what the card's hint is about | throbbing pen ring | I3 | yes |
| `chargeCue` | where the charge goes | throbbing ring on each point, lettered once | I3 | yes |
| `chargeNote` | CHARGES ARE SET. GET CLEAR! | the pen, over the target, above everything | I3 | yes |
| `selectCue` | CLICK A MAN TO START | a ring round each man, and the words | I2 | yes |
| `canisterRings` | where the canisters are | blue ring and name | I7 | no |
| `canisterCue` | when each canister lands | its ring pops as it lands | I7 | no |
| `timerTin` | the tin of time pencils | stays paper; placed by `hexToScreen` (I1: it is) | I1 | no |

### Before the drop

| Field | What it says | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `drop` | each run's line, wind, jump points and landing ground | lines and ground decals; the runs' names on the sheet, with their rollovers and clicks | I2 | yes |
| `targetRings` | the targets and the exfil, ringed with notes | pen rings and notes | I3 | yes |
| `dropCue` | PICK A DROP DIRECTION, then HIT SPACE TO JUMP | the pen, and a ring round each run's name | I2 | yes |
| `dropCueAt` | where that is lettered | the same hex, through `hexToScreen` | I2 | yes |

### Shows, timed from `since`

| Field | What it shows | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `dropShow` | the aircraft, the men and canisters coming down | plain in I3; the Dakota and canopies in I6 | I3 | yes |
| `garrisonShow` | every enemy walking, the "!", what was heard, trails found | enemies travel their hexes at the paper board's pace; ripples on the ground | I3 | yes |
| `shotShow` | a burst, or a kill | flash and tracer, larger than paper's, and the light of it on the ground (I4) | I3 | yes |
| `strikeShow` | the knife, or the line cut | the stain; the target's line flickering blue-white, with shadows (the plain look keeps paper's flash) | I3 | yes |
| `flyShow` | the RAF diversion | plain in I3; the aircraft in I6 | I3 | yes |

### Page: words the board never draws

| Field | Read by | Phase | Done |
|---|---|---|---|
| `place`, `site`, `moveLabel`, `riskLabel`, `tracksLabel`, `hideLabel`, `blastLabel`, `noiseLabel`, `searchLabel`, `targetLabel`, `aidLabel`, `commandLabel`, `dropLabel`, `manReadout`, `enemyActs`, `climbAbove` | the readout | I2 | yes |
| `hoverEnemyVision`, `hoverEnemyFacing`, `hoverEnemyNext`, `garrisonSetsOut`, `returnFire` | the readout, for an enemy or a man in contact | I2 | yes |
| `actions`, `dropRuns` | the strip's buttons | I2 | yes |
| `alert`, `mission` | the dial, the mission panel | I2 | yes |
| `traitEffectsById`, `command`, `unseenPoints`, `weightById`, `aid`, `diversionUses`, `diversionName`, `diversionDevice`, `diversionVerb` | the roster and its rollovers | I2 | yes |

### The light

| Field | What it says | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `night` | how much of the night has gone, 0 to 1 (`nightGone`) | the hour's light; paper draws nothing | I4 | yes |

## Parity: what the board reads straight from the state

`view` is only half of what is drawn. The paper board also reads these from `state`, and the
iso board must too.

| State | Iso drawing | Phase | Done |
|---|---|---|---|
| `units` | each man: number, role, name, AP dots, charges, orders chevron, rank flash, spent, contact "!", wound, hidden; travel along `trail`; his death | I2 | yes |
| `enemies` | each enemy: type, facing, suppressed, open to a kill, cannot be killed, watching; travel along `walked` | I2 | yes |
| `objectives` | each target whole, cut or destroyed; charge points; name; its wires whole or parted; DESTROYED, or LINE CUT, on a standing card (I5; printed in the plain look) | I2 | yes |
| `charges` | a set charge and its stopwatch | I2 | yes |
| `droppedCharges` | a satchel on the ground | I2 | yes |
| `canisters` | the canister, its charges in orange dots | I7 | no |
| `parachutes` | the canopy on the ground | I2 | yes |
| `bodies` | ours or theirs; the stain of a knife | I2 | yes |
| `noises` | the ringed, labelled noise | I3 | yes |
| `scorched` | burnt ground where a charge went off (I5; printed soot in the plain look) | I3 | yes |
| `report` | this turn's bangs: jolt, shock ring, no BOOM! (the plain look keeps it); flame, sparks, smoke and light (I4) | I3 | yes |
| `speech` | the men's lines | I3 | yes |
| `selectedUnitId`, `selectedHex`, `hoverHex`, `phase` | selection, hover, and whether the drop is on | I2 | yes |

**A man is a piece, not a counter, but all his counter says must still be there.** On the
grey-box he is a token wearing the counter's face. From I5 he is a figure, and the counter's
facts (name strip, number, AP dots, charges) go on a small plate on the sheet under him
**(proposed)**.
