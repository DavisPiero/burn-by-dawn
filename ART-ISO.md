# BURN BY DAWN — The isometric view (SPEC.md §11)

Part of §11 of the specification, as authoritative as SPEC.md. It says how the board looks
when the player picks **ISOMETRIC**: the camera, the mood, the light, how every risk and
cue reads on 3D ground, and what stays paper. Read it before touching `src/render-iso/`,
`data/iso/`, `assets/iso/` or `tools/lookdev/`.

**The paper board's rules still hold where this file is silent.** `ART-DIRECTION.md`,
`ART-CARDS.md` and `ART-PLAY.md` say what each thing *means*; this file says how the iso
board *draws* it. The phases (I0 to I7) and their gates are in `ROADMAP.md`. Section
numbers (§4, §6) are SPEC.md's.

**Status: signed off with I0 (20 Dec 2026), nothing built.** Lines marked **(proposed)** are
Claude's guesses until the operator confirms them, at the latest in the phase that builds them.

---

## What it is

A lit, animated **3/4 diorama** of the same board: a model on a table at night, seen from
the south, with dawn coming up on it. Same rules, maps, missions, AI, score and seeds.
Only the board's drawing changes, and the player can switch at any moment in a game.

1. **The risk reads first.** The design spine (SPEC.md) is that the player sees the risk
   before committing. If a tree, a shadow or a pretty light hides a pip, the tree, the
   shadow or the light gives way.
2. **The board decides nothing.** It reads `(state, view)` as the paper board does (rule 7).
   Heights, models and lights are art: no rule reads them.
3. **Light never lies.** The garrison's torchlight falls on exactly the hexes each man sees,
   no more and no fewer, worked out by the rules (`visionById`). No other light says anything
   about being seen: §6 has no light in it, so the board is moonlit all over and no dark
   corner looks like a place to hide.
4. **Plainer, never broken.** A terrain, prop or piece with no iso art draws as a plain
   prism or token.

## The camera

- From the **south, looking north**, so north is up as on paper, at **38° above the
  board** (as the look-dev script has it; true 2:1 isometric is 30°).
- **Perspective, through a long lens** (the operator's, 20 Dec 2026: it looks better and
  clearer, and the hexes looked squashed in orthographic). 85 mm on a 36 mm frame, so the back
  row is drawn at about 85% of the front row's size. **Orthographic is the fallback**, if
  perspective makes trouble with clicks, or pips at the back prove too small. So nothing may
  assume either: all placing goes through `hexToScreen` and `hexAtEvent`, and the projection is
  one setting.
- Pips, notes and markers on the overlay sheet are one size all over the board, whatever the
  hex under them.
- **The whole board is always in frame** at the default zoom, at 1280x800, with no pan.
- **It keeps the paper board's box (proposed)**, so the spread never moves when the view is
  switched. At 38° the board is only about 60% as deep as on paper, so it fills about two thirds of
  the box's height. The rest is for tall art, sky and haze at the top and the table's edge
  below. **If hexes prove too shallow to read or click in I2, raise the camera**: 45° gives
  71%, 50° gives 77%, at the price of seeing less of the sides of things.
- Zoom, and a turn of the board by 90°, come in I3. **`E` is taken** (pass a charge), so
  Q and E cannot turn the board; `Q`, `F`, `G`, `J`, `L`, `V`, `[` and `]` are free. One key,
  `Q`, a quarter turn a press **(proposed)**. The board is wider than it is deep, so turned
  90° it must be drawn smaller to fit; if that reads badly, rotation is dropped.

## The ground

- The hex is the unit: pointy-top, the centre where `hex.js` puts it, **3 m from centre to
  corner** in model units, a man 1.8 m. Men and enemies are drawn larger than life against
  trees and houses, as model soldiers are **(proposed; size settled in I2)**.
- Each terrain is a hex prism at its **art height** with its dressing on it. Heights, models,
  variants and lights live in `data/iso/terrain-art.json` by terrain id, never in
  `terrain.json`, and never in a rule.
- Starting heights are the look-dev script's: the ridge up 1.3 m, wood up 0.1 m, marsh down
  0.25 m, **the water about 1 m below its bank** (the operator likes it low), the rest level.
- **Each hex is a tile with a fine chamfer** (the operator's, 20 Dec 2026): about 0.15 m, crisp, two
  or three pixels on screen, just enough to catch the light. The chamfer is the grid: no line is
  drawn over the ground. **Never wide or rounded**: that was tried and looked like CGI. Beside
  water it falls away as a bank.
- **The ground rolls, barely**: a slow swell of about 0.25 m at most, felt in the light more than seen.
  Buildings, emplacements and the railway sit level. It is art only, and the pieces and
  decals follow it.
- **Roads are worn into the land**: a shallow dirt bed with two soft wheel ruts.
- **What runs on, runs on**: woods, hedges, roads, water and the railway cross from hex to hex
  over the bevels.
- **Hedges flow** (the operator's): one leafy mass, curving through its hexes as on paper, joined
  by the paper board's own rule (`hedgeTree`), so they meet in a T and never in a triangle.
- The map's art-only fields (`roadArt`, `printedAs`, `railway`, `places`, walls, `exfilArt`)
  mean the same here.

## Mood and palette

**A comic book brought to life, not a photograph** (the operator's, 20 Dec 2026), **and quiet: the
pastel appeal comes first.** Three goes settled it. The paper's own colours, lit, looked like
painted card; natural colours at full strength looked garish. What holds is the pastels with a small
part of the natural colour let in. When in doubt, the quieter one.

- **The land is pastel**: sage meadow, paler straw by the roads and water (as printed), soft dirt,
  grey-blue water, cream walls, dusty red and slate roofs. Each ground has one second tone, close
  to the first, melting into it. Torches, reds, blues and fire are the only strong colours, so
  they carry.
- **Light is tinted, never coloured**: the moon is cool white, the sun warm white. A strongly blue
  or orange key is what turned the greens garish.
- **Simple models, shaded in a few flat steps**: big shapes that read at a glance, no fine surface
  detail, no smooth plastic gradients on trees and hedges. Where a model could be plainer, plainer.
- **The table is not flat black**: a soft pool of light round the board, falling away to the corners.
- **An ink line round everything that stands up**: buildings, trees, hedges, men, the bridge, the
  fire. Drawn as a shell round the model, so it needs no add-on.
- **Ben-Day dots come up in the shade** and only there, faint: the halftone is now made by the
  light. A little paper grain on the flat colour. Full light is flat spot colour.
- **Men stand on their counters**: a chit in army green with a paper rim (leader blue for
  Holloway), or in ink with a red rim for the garrison.
- **The language is still the print's.** The overlays, markers and pen keep the paper
  palette and its meanings: cold blue is where he can go, danger red is spotted or a blast,
  army green is ours and getting clear, leader blue is Holloway's alone, fire orange is
  flame, fuses and carried charges. **One new colour carries meaning: torch yellow
  (`#FFD98A`)**, what the garrison sees, in place of the paper board's faint red tint. Red on the
  ground is then always a danger to act on.
- No ground, building or uniform uses the reserved reds and blues at a strength that could
  be taken for an overlay (roofs may be red and blue, as printed).
- **The UI and the comic panels stay as they are.**

## The light

The night runs on **one number, from 0 (turn 1) to 1 (the night's last turn)**: `(turn − 1) /
(last turn − 1)`. It is never keyed to a turn's number, as the missions' nights differ:
**France's last turn is 16**, the aqueduct's and the airfield's differ, and a boat called in
early shortens one. The last turn is worked out in `main.js` (`lastTurn`), so the board needs
it as a **new view field** (`night`, below).

| Night | Looks like | Key light | Table behind | Lamps |
|---|---|---|---|---|
| 0 | A clear night under a cool full moon | Moon, strong, cool white, 43° up | Ink blue | Full |
| 0.6 | The moon going down | Moon, weaker, lower | Slate | Nearly full |
| 0.7 | Between moon and sun | Faint pink from the east | Grey | Fading |
| 0.9 | First light | Low gold sun from the east, long shadows | Warm grey | Low |
| 1 | Dawn | The same, higher and stronger | Brown gold | Almost out |

- **Bright enough never to be a struggle** (the operator's): at any hour, with nothing selected,
  every man, enemy, hedge, road and bank is told apart at a glance at 1280x800. Night is said by
  the colour of the light and the dark round the board, not by darkness on it.
- **The moon stands in the north-west**, behind the board and to the left, so shadows fall down and
  to the right, as the paper board prints them, and the water lies between it and the player.
- **One light casts shadows over the whole board**, the key. A soft bounce from the player's side,
  casting none, keeps faces from going black. Lamps and flashes are capped in number; which of them
  may cast shadows is settled by speed, in I4.
- **Torchlight is the garrison's sight** (the operator's). Each man carries a torch. Its pool lies on
  exactly the hexes he sees, brightest near him, with a thin bright edge where his sight ends.
  It swings with his facing, stops at a hedge or a wall as his sight does, grows with the alert's
  bonus, and goes out when he is suppressed. At dawn the glow is weaker and the edge keeps it
  readable. Hovering him makes his pool strong. The lamp itself also lights what stands in it.
- **Explosions and sparks are light sources** (the operator's): a blast throws orange light across the
  land, with sparks as streaks, smoke lit from beneath, and shadows thrown outward. Then its
  wreck burns, flickering, for the rest of the night. A shot lights the ground round it for an instant.
- **Headlights** (the operator's): the goods train's lamp runs along the rails ahead of it, and the
  airfield's perimeter car has a pair. The car's follow its sight, as a torch does. **The train
  sees nobody, so its beam is white and has no edge**, and is never taken for a torch.
- **Water shimmers in the moonlight** (the operator's): bright ticks like the ones printed on the
  paper canal, drifting slowly, coming and going.
- **Cloud shadows** drifting slowly over the board: a bonus for polishing, I7 (the operator's). Soft and
  shallow, never dark enough to hide a man or look like a blast's ground.
- Windows glow, small and warm.
- **A glow round lamps and fire** is in the stills. In the game it is either soft glow sprites or a
  Three.js add-on (bloom), which must be asked for first (CLAUDE.md rule 1). Sprites **(proposed)**.
- Any grade or grain is over the world only, never over the overlays or lettering.
- The dawn strip on the right page still tells the time. The light agrees with it and
  never replaces it.

## How the overlays read

**Two kinds of drawing (proposed):**

1. **Ground decals**, in the 3D world: flat colour that follows the ground's height, drawn
   over terrain and under pieces. They are **unlit** (torchlight
   apart), so a red hex is the same red at
   midnight and at dawn, and shadows never darken them.
2. **The overlay sheet**, a transparent SVG over the 3D picture: everything lettered or worn
   as a marker. It uses the same sprites from `theme.js` and the same pen lettering, upright
   and at the same size in pixels as on paper, placed by `hexToScreen`. It is crisp, the
   art is not drawn twice, and the markers' rollovers have something to hang on.

**Order**, bottom to top: terrain; the decals (torchlight, blast ground, move range and its
outline, routes, the plan); what lies on the ground; pieces; then, on the sheet: markers,
risk pips, rings and notes, speech, the charge note.

**When tall things are in the way:**

- A man or enemy behind cover is drawn through it as a flat **silhouette** in his side's colour.
- Tall terrain near the mouse, over the planned path or over the selected man **fades** until
  his hex can be read.
- Decals on a hex behind a wood or a house still show at their outline.
- Pips, notes and markers are on the sheet, so nothing in the world can cover them.

**Hover is by hex, not by model**: the mouse means the ground hex under it. Where a tall model
covers a hex behind it, the hex on the ground wins; a piece wins over both.

## What stays paper

In both views, unchanged: the right page (strip, dial, mission panel, roster), the readout, the
turn log, every card, the contents page, the comic panels, the counter key, the **?** pages'
scenes, the margin and its menu, the loading page, all lettering, all portraits and
paintings, all sound.

- **The counter key and the ? pages show paper counters** even in the iso view, so a man
  who only plays iso learns from pictures of chips he never sees. Accepted for now; looked
  at in I7.
- **`?layout` is a paper tool.** It drags and paints on the SVG board, so it opens the paper
  view. `data/layout.json`'s nudges are for the paper board: the iso board starts from the
  hex and may need its own.

## The switch

- ISOMETRIC / PAPER in the gear menu, and `?skin=iso` / `?skin=paper`. PAPER is the default
  until the operator says otherwise **(proposed)**. The choice lasts for the session (rule 9).
- Switching mid-game rebuilds the board from the same state: same turn, selection and undo.
  A show in progress (the drop, the garrison's walk) is ended, not replayed.
- If the browser cannot draw 3D (no WebGL), the game stays on paper and the menu says so.

## The board contract

As `ISO-PLAN.md` lists it: `createBoard`, `renderPieces`, `paintPlaces`, `paintClearHexes`,
`resetBoardMemory`, `dropTimeline`, `diversionTimeline`, `canisterPopAt`, `pickDiversionLine`,
and the two new calls `hexToScreen(q, r)` and `hexAtEvent(event)`.

The plan names five places outside `board.js` that assume a flat SVG board. Reading the code
for this file found **five more for I1**:

6. **The spread is sized from the board's shape**: `main.js` gives `fitSpread` the aspect of
   `boardPixelBounds`. Both boards must give the same shape, or switching moves the page.
7. **The sprites live inside the paper board**: `createBoard` puts `theme.js`'s symbols in the
   board's own SVG, and the right page's pictures use them. They must move to a holder of
   their own, or taking the paper board away blanks the page.
8. **Rollovers hang on the board's nodes**: `onMarkerHover`, `onEnemyMarkerHover` and
   `onRunHover` hand `main.js` a DOM node to put the popup by. The overlay sheet gives one.
9. **Right-click to cancel** is listened for on the board's SVG.
10. **`?layout`** (`layout-tool.js`) reads `data-q` and the SVG's matrix throughout: paper only.

## Parity: every field of the view

The `view` object `main.js` builds (`deriveView`, `deriveTargeting`, `deriveDrop`). **103
fields**: 81 in the object as first made, 22 added after. The plan's "about 70" was low.
**A field added to `view` gets a row here in the same commit.**

*Phase* is when its drawing first works; the light and the animation of it may come later.
*Done* is `no` until it is seen working in the iso view. **Page** rows are words or numbers
the right page, the readout or a rollover prints: the board draws nothing for them, and they
need only the hover and selection to work (I2).

### On the ground

| Field | What it says | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `reachable` | where he can move | blue decal on each hex, one outline round the lot | I2 | no |
| `dangerWash` | what going there would do | the same decal red (spotted) or green (breaks contact) | I2 | no |
| `visionById` | what each enemy sees | his torch: a yellow pool on exactly those hexes, edged; strong for the hovered one | I2 | no |
| `hoverEnemyNextArea` | what he sees next turn | dashed outline only | I3 | no |
| `nextFacing` | each enemy's facing next turn | hollow dashed wedge on the ground at his feet | I3 | no |
| `routes` | patrol routes | line on the ground with arrowheads | I2 | no |
| `plan` | the hovered move | line along the hexes with the AP count on each, blue, red from the first hex he is spotted | I2 | no |
| `planHidden` | a lesson bars this path | the plan is not drawn | I2 | no |
| `exfil` | the way out | green outlined ground | I2 | no |
| `exfilShut` | the boat is not in | the outline dashed, red | I3 | no |
| `goOut` | time to go | the exfil's ground throbs green; GET OUT! on the sheet | I3 | no |
| `blastArea` | a blast this turn | red ground | I2 | no |
| `blastKillArea` | where it kills | stronger red inside it | I2 | no |
| `blastPulse` | it goes off this turn | that red throbs | I3 | no |
| `laterBlastArea` | a blast to come | faint red ground | I3 | no |
| `previewBlastArea` | the hovered target's blast | faint preview ground | I3 | no |
| `previewBlastKillArea` | where that would kill | stronger inside it | I3 | no |
| `commandArea` | Holloway's orders reach | dashed outline, leader blue | I3 | no |
| `commandCloseArea` | where they are strongest | finer dash inside it | I3 | no |
| `swimArea` | the far bank he can swim to | dotted blue outline | I3 | no |
| `targets` | legal targets while aiming | outlined hexes | I2 | no |
| `throwPreview` | a stone's landing and earshot | pebble in a ring, shaded ground in earshot | I3 | no |
| `printWatch` | snow where prints would be found | hatched ground | I7 | no |
| `prints` | tracks in the snow | boot prints pressed in the snow, fading by `strength` | I7 | no |
| `hoverTrail` | the hovered trail | its prints outlined, dashed | I7 | no |
| `bootHexes` | where this move leaves prints | a boot mark on each path hex | I7 | no |
| `highlightHex` | the hex a log line is about | outlined hex | I3 | no |

### Pieces and things

| Field | What it says | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `hoverEnemy` | the enemy under the mouse | dashed red ring at his feet | I2 | no |
| `hoverManId` | our man under the mouse | the same ring at his | I2 | no |
| `aidTargetIds` | who can be aided or handed a charge | a target ring at each man's feet | I3 | no |
| `hearsIds` | who would hear the stone | those enemies marked | I3 | no |
| `train` | the goods train, car by car | a car to a hex, turned along the line, running between turns; wrecked cars thrown off it | I3 | no |
| `boat` | the boat coming in | the boat, rowed in from where it was | I7 | no |
| `ghost` | the first move, shown | a faint copy of him walking a short path | I3 | no |
| `hoverObjective` | the target under the mouse | its outline strengthened | I2 | no |
| `chargedObjectiveIds` | every charge it needs is set | no empty charge points; ALL CHARGES SET on the sheet | I2 | no |
| `winTargetIds` | what the win needs | the star by its name | I2 | no |

### Markers and lettering, on the overlay sheet

| Field | What it says | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `risk` | the risk on each hex of the plan | pips over each hex, the cross where spotted, the pen note, the line from who sees him | I2 | no |
| `landing` | a swim's far bank risk | the same pips there | I3 | no |
| `coverAt` | the cover where the move ends | the shield | I2 | no |
| `aim` | what he is aiming at | crosshair, or the red cross, red if it can be done, grey if not | I2 | no |
| `strikes` | who he could strike now | the red disc by that enemy | I3 | no |
| `firedOn` | who is about to be shot at | the throbbing crosshair over the man | I3 | no |
| `alarmed` | who raised the alarm, and why | the "!" over him, with its rollover | I3 | no |
| `cries` | what he called out | the bubble beside the "!" | I3 | no |
| `swimMarks` | who could swim from here | the wave, full or faint | I3 | no |
| `late` | who cannot reach the exfil in time | the red clock | I3 | no |
| `searchHexes` | where the garrison will look | the dashed ring with its "?" | I3 | no |
| `exfilLabel` | EXFIL, or BOAT · TURN n | the label | I2 | no |
| `labels` | where names were placed by hand | read only where the iso board needs a nudge of its own | I3 | no |
| `speakers` | whose speech shows | the bubbles, tail to the man | I3 | no |
| `manNotes` | words under a man | the pen: BREAK CONTACT!, GET CLEAR!, a lesson's line | I3 | no |
| `getClear` | the way out of a blast | pen arrow to the nearest clear hex | I3 | no |
| `hintRings` | what the card's hint is about | throbbing pen ring | I3 | no |
| `chargeCue` | where the charge goes | throbbing ring on each point, lettered once | I3 | no |
| `chargeNote` | CHARGES ARE SET. GET CLEAR! | the pen, over the target, above everything | I3 | no |
| `selectCue` | CLICK A MAN TO START | a ring round each man, and the words | I2 | no |
| `canisterRings` | where the canisters are | blue ring and name | I7 | no |
| `canisterCue` | when each canister lands | its ring pops as it lands | I7 | no |
| `timerTin` | the tin of time pencils | stays paper; placed by `hexToScreen` | I1 | no |

### Before the drop

| Field | What it says | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `drop` | each run's line, wind, jump points and landing ground | lines and ground decals; the runs' names on the sheet, with their rollovers and clicks | I2 | no |
| `targetRings` | the targets and the exfil, ringed with notes | pen rings and notes | I3 | no |
| `dropCue` | PICK A DROP DIRECTION, then HIT SPACE TO JUMP | the pen, and a ring round each run's name | I2 | no |
| `dropCueAt` | where that is lettered | the same hex, through `hexToScreen` | I2 | no |

### Shows, timed from `since`

| Field | What it shows | Iso drawing | Phase | Done |
|---|---|---|---|---|
| `dropShow` | the aircraft, the men and canisters coming down | plain in I3; the Dakota and canopies in I6 | I3 | no |
| `garrisonShow` | every enemy walking, the "!", what was heard, trails found | enemies travel their hexes at the paper board's pace; ripples on the ground | I3 | no |
| `shotShow` | a burst, or a kill | flash and tracer, then the light of it in I4 | I3 | no |
| `strikeShow` | the knife, or the line cut | the stain; the exchange sparking | I3 | no |
| `flyShow` | the RAF diversion | plain in I3; the aircraft in I6 | I3 | no |

### Page: words the board never draws

| Field | Read by | Phase | Done |
|---|---|---|---|
| `place`, `site`, `moveLabel`, `riskLabel`, `tracksLabel`, `hideLabel`, `blastLabel`, `noiseLabel`, `searchLabel`, `targetLabel`, `aidLabel`, `commandLabel`, `dropLabel`, `manReadout`, `enemyActs`, `climbAbove` | the readout | I2 | no |
| `hoverEnemyVision`, `hoverEnemyFacing`, `hoverEnemyNext`, `garrisonSetsOut`, `returnFire` | the readout, for an enemy or a man in contact | I2 | no |
| `actions`, `dropRuns` | the strip's buttons | I2 | no |
| `alert`, `mission` | the dial, the mission panel | I2 | no |
| `traitEffectsById`, `command`, `unseenPoints`, `weightById`, `aid`, `diversionUses`, `diversionName`, `diversionDevice`, `diversionVerb` | the roster and its rollovers | I2 | no |

### Needed, and not in the view yet

| Field | Why | Phase |
|---|---|---|
| `night` | the turn and the night's last turn, for the light. `state.turn` is there; the last turn is a rule (`lastTurn`), which a board may not work out | I4 |

## Parity: what the board reads straight from the state

`view` is only half of what is drawn. The paper board also reads these from `state`, and the
iso board must too.

| State | Iso drawing | Phase | Done |
|---|---|---|---|
| `units` | each man: number, role, name, AP dots, charges, orders chevron, rank flash, spent, contact "!", wound, hidden; travel along `trail`; his death | I2 | no |
| `enemies` | each enemy: type, facing, suppressed, open to a kill, cannot be killed, watching; travel along `walked` | I2 | no |
| `objectives` | each target whole, cut or destroyed; charge points; name; DESTROYED | I2 | no |
| `charges` | a set charge and its stopwatch | I2 | no |
| `droppedCharges` | a satchel on the ground | I2 | no |
| `canisters` | the canister, its charges in orange dots | I7 | no |
| `parachutes` | the canopy on the ground | I2 | no |
| `bodies` | ours or theirs; the stain of a knife | I2 | no |
| `noises` | the ringed, labelled noise | I3 | no |
| `scorched` | the scorch where a charge went off | I3 | no |
| `report` | this turn's bangs: flash, jolt, shock ring, smoke, BOOM! | I3 | no |
| `speech` | the men's lines | I3 | no |
| `selectedUnitId`, `selectedHex`, `hoverHex`, `phase` | selection, hover, and whether the drop is on | I2 | no |

**A man is a piece, not a counter, but all his counter says must still be there.** On the
grey-box he is a token wearing the counter's face. From I5 he is a figure, and the counter's
facts (name strip, number, AP dots, charges) go on a small plate on the sheet under him
**(proposed)**.

## The look-dev stills

Made from the real France map by `tools/lookdev/build_board.py`, headless, from the repo folder:

```
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -noaudio --python-exit-code 1 --python tools/lookdev/build_board.py -- --stills docs/lookdev
```

`--factory-startup` keeps the operator's add-ons out of it. **Never through the Blender MCP.**

| Still | France's turn | Night | Shows |
|---|---|---|---|
| `turn01_moonlight.png` | 1 | 0 | the full moon, torches, shimmer, windows |
| `turn05_blast.png` | 5 | 0.27 | the bridge going up, its light, sparks and smoke |
| `turn10_train.png` | 10 | 0.6 | the goods train with its headlamp, where `train.js` has it that turn |
| `turn15_firstlight.png` | 15 | 0.93 | the low sun, long shadows, torches fading |

They set the look, the light and the camera that I4 is judged against. The models are stand-ins
(I5 makes the real ones). The torch pools are the rules' own hexes: the script copies
`visibleHexes`, and all eight enemies matched the game's when it was written.

**Not in them:** anything the player's hand draws (move range, plan, pips, labels, notes), which is
I2's and I3's to prove; and movement, so the shimmer, the flicker and the sparks are one frozen frame.
