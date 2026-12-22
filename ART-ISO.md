# BURN BY DAWN — The isometric view (SPEC.md §11)

Part of §11 of the specification, as authoritative as SPEC.md. It says how the board looks
when the player picks **ISOMETRIC**: the camera, the mood, the light, how every risk and
cue reads on 3D ground, and what stays paper. Read it before touching `src/render-iso/`,
`data/iso/`, `assets/iso/` or `tools/lookdev/`.

**The paper board's rules still hold where this file is silent.** `ART-DIRECTION.md`,
`ART-CARDS.md` and `ART-PLAY.md` say what each thing *means*; this file says how the iso
board *draws* it. The phases (I0 to I7) and their gates are in `ROADMAP.md`. Section
numbers (§4, §6) are SPEC.md's.

**Status: signed off with I0 (20 Dec 2026). I0b (every terrain and object in plain form, the
cinematic look, the land past the edge) signed off in stills (21 Dec 2026). France plays on it
in plain blocks: I2 and I3 (everything paper shows) signed off
22 Dec 2026. The light, water, glow and fire are in the game since I4 (**built, not signed off**); the real models are I5's.** Lines marked **(proposed)** are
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

- From the **south, looking north**, so north is up as on paper, at **50° above the
  board** (the operator's, 22 Dec 2026, from stills at 38, 45, 50 and 55: the higher angles use
  the space better, and 50 keeps more form than 55; the look-dev stills are at 38°).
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
  switched. At 50° the board is about 77% as deep as on paper, so it fills most of
  the box's height. The rest is land running on past the map, into haze at the top. The angle is one number, in `data/iso/camera.json`.
- **Counters still overlap a little when men bunch.** The man picked is drawn over the rest, and
  the one under the mouse over him, so a hidden name can always be read.
- **Zoom** (I3): the wheel, or two fingers, toward the mouse, up to `zoom` times in
  `data/iso/camera.json`; dragging moves a zoomed board; `F` shows it whole again. **Everything
  grows together**, the sheet's lettering too, so a note never drifts from what it points at. The
  board goes back to whole by itself when the turn passes or an aircraft comes over, so nothing
  happens out of frame. Zooming only takes a window on the same picture (`look`, `camera.js`):
  where a hex is on the sheet never changes.
- **The board does not turn** (dropped with I3's plan, the operator's, 22 Dec 2026): turned 90° a
  back-row hex went from 40 pixels wide to 32, and fading and zoom answer the same need. `Q` is free.

## The ground

- The hex is the unit: pointy-top, the centre where `hex.js` puts it, **3 m from centre to
  corner** in model units, a man 1.8 m. Men and enemies are drawn larger than life against
  trees and houses, as model soldiers are **(proposed; size settled in I2)**.
- Each terrain is a hex prism at its **art height** with its dressing on it. Heights, models,
  variants and lights live in `data/iso/terrain-art.json` by terrain id, never in
  `terrain.json`, and never in a rule.
- Heights are in that file: **the water lies about 1 m below its bank** (the operator likes it low),
  Gunnerside's gorge about 3 m down, crags about 2 m up.
- **A map may change how a terrain looks on it** (`maps`, in the same file): a road crosses sand on
  the airfield and snow at Gunnerside.
- **Each hex is a tile with a fine chamfer** (the operator's, 20 Dec 2026): about 0.15 m, crisp, two
  or three pixels on screen, just enough to catch the light. The chamfer is the grid: no line is
  drawn over the ground. **Never wide or rounded**: that was tried and looked like CGI. Beside
  water it falls away as a bank.
- **The ground rolls, barely**: a slow swell of about 0.25 m at most, felt in the light more than seen.
  Buildings, emplacements and the railway sit level. It is art only, and the pieces and
  decals follow it.
- **Roads are worn into the land**: a shallow dirt bed with two soft wheel ruts.
- **The land runs on past the map** (the operator's, 20 Dec 2026), so the board is not a tray floating
  in space. Each edge hex carries its ground outwards; woods, water, hedges, roads and the railway
  go on and wander, and buildings and targets do not. **The hex grid stops at the map's edge, and
  past it the land is dimmer**, sinking into the night's haze. That is how the play area reads. It
  must never look like a fog of war: nothing is hidden there. No rule, click or hover reaches it.
- **What runs on, runs on**: woods, hedges, roads, water and the railway cross from hex to hex
  over the bevels.
- **Hedges flow** (the operator's): one leafy mass, curving through its hexes as on paper, joined
  by the paper board's own rule (`hedgeTree`), so they meet in a T and never in a triangle.
- The map's art-only fields (`roadArt`, `printedAs`, `railway`, `places`, walls, `exfilArt`)
  mean the same here.

## Mood and palette

**An elaborate tabletop war game by moonlight** (the operator's, 21 Dec 2026, after I0b): the feel of
miniatures under a lamp, from a gentle shallow focus past the map's edge and a soft felt-like ground,
as France has it. No table edge is drawn. **Realistic, vivid and cinematic, with the pastels kept** (the
operator's, 20 Dec 2026, after I0: "as realistic and vivid and cinematic as possible, rather than
cheap and basic looking", by subtle light and colour, fine textures and some post-processing). This
replaces I0's drawn look: **the ink line, the Ben-Day dots and the flat-stepped shade are gone from
the world**. What I0 settled about colour holds: quiet first. When in doubt, the quieter one.

- **The land is pastel**: sage meadow, pale sand, grey rock, blue-white snow, cream walls, dusty red
  and slate roofs. Each ground has two close tones worn into each other, and farmland lies in
  faint patches of different fields. Torches, reds, blues and fire are the only strong colours, so
  they carry.
- **Light is tinted, never coloured**: the sun is warm white. The moon is a clear cool blue (the
  operator's, 21 Dec 2026, seen on France, Gunnerside and the airfield, and confirmed at I3b's sign-off); keep the greens and sand
  muted under it, since a strong key on saturated ground is what turned the greens garish.
- **Fine texture, simple shapes**: grass, grit, ripples, plank and rust are in the surface, small and
  low in contrast. The shapes stay big and plain, and read at a glance.
- **Leaves are leaves**: trees, hedges and reeds are clouds of small leaves with light caught on
  their tops, in place of smooth lumps.
- **The picture is finished like film**: a soft glow round lamps and fire, cool shadows and warm
  lights, a gentle contrast curve, a slight darkening at the corners, a little grain. All of it on
  the world only, never on the overlays or lettering.
- **Men stand on their counters**: a paper face, a thin ink ring, and a wide rim in the side's
  colour: a light army green for ours (leader blue for Holloway), red for the garrison. The face
  gives every dark figure a pale disc of its own whatever the ground, and the rim says the side
  (the operator's, I3b; an olive face was the grass's own colour).
- **The language is still the print's.** The overlays, markers and pen keep the paper
  palette and its meanings: cold blue is where he can go, danger red is spotted or a blast,
  army green is ours and getting clear, leader blue is Holloway's alone, fire orange is
  flame, fuses and carried charges. **One new colour carries meaning: torch amber**
  (deeper than I0's yellow, the operator's, 22 Dec 2026, from France at night; its edge `#FFBE5C`), what the garrison sees, in place of the paper board's faint red tint. Red on the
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

| Night | Looks like | Key light | Haze past the edge | Lamps |
|---|---|---|---|---|
| 0 | A clear night under a cool full moon | Moon, strong, cool white, 43° up | Ink blue | Full |
| 0.6 | The moon going down | Moon, weaker, lower | Slate | Nearly full |
| 0.7 | Between moon and sun | Faint pink from the east | Grey | Fading |
| 0.93 | First light | Low gold sun from the east, long shadows | Warm grey | Low |
| 1 | Dawn | The same, higher and stronger | Brown gold | Almost out |

- **Bright enough never to be a struggle** (the operator's): at any hour, with nothing selected,
  every man, enemy, hedge, road and bank is told apart at a glance at 1280x800. Night is said by
  the colour of the light and the dark round the board, not by darkness on it.
- **The moon stands in the north-west**, behind the board and to the left, so shadows fall down and
  to the right, as the paper board prints them, and the water lies between it and the player.
- **The moon falls in a pool the shape of the board** (the operator's, 21 Dec 2026): every hex evenly
  lit (rule 3), the land past the edge falling quickly but softly into the dark, a strong vignette
  like a spotlight's penumbra. By first light it has mostly lifted.
- **One light casts shadows over the whole board**, the key. A soft bounce from the player's side,
  casting none, keeps faces from going black. Lamps and flashes are capped in number; which of them
  may cast shadows is settled by speed, in I4.
- **As built (I4).** The numbers are `data/iso/light.json`'s; `light.js` turns the lamps up and down, `shade.js` is what
  the night does to every surface, `water.js`, `blaze.js` (fire, sparks, smoke) and `finish.js` (glow, grade, grain) the rest.
  The hour moves over about a second and a half when the turn passes. The moon and the sun never slide round to be one
  another: the light dips and changes over. The moon, and a blast's lamp over it, cast shadows; nothing else does.
- **What is laid on the ground is drawn after the film finish** (`decals.js`, a scene of its own), so its colours never change
  with the hour or glow. The torches are light in the world, so they do.
- **Until I5 the counters are on the sheet and catch no light**, and the torch's lamp lights no figure.
- **It always moves**, about 30 pictures a second, stopping while the window is hidden. A machine that cannot keep up loses the
  water's mirror first, then the finest detail (`slow` in `light.json`).
- **The plain look is kept**: `?light=plain` is I2's board in its one even light, beside this one and never through it.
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
- **Water shimmers in the moonlight** (the operator's): ripples catching the moon, drifting slowly,
  coming and going, thickest under the moon.
- **The pieces have a soft light of their own**, on men, enemies and the objectives (the operator's,
  21 Dec 2026), so they stand out from the ground at any hour. Highlights on everything else are softer.
- **Shadows are light and cool**, never dark enough to cost a man or a hedge its reading.
- **Focus**: the play area is sharp; only the land past the edge falls gently out of focus.
- **Water reflects** its banks and trees, at low resolution (the operator's, 21 Dec 2026; the level most of a map's water lies at, the marsh having ripples only), with a wet
  dark band and a faint lapping line where it meets the shore.
- **Cloud shadows** drifting slowly over the board: a bonus for polishing, I7 (the operator's). Soft and
  shallow, never dark enough to hide a man or look like a blast's ground.
- Windows glow, small and warm.
- **The glow, grade and grain** are in the stills. In the game they need either Three.js's
  post-processing add-ons or shaders of our own. **The add-ons, from I4** (the operator's, 21 Dec
  2026; CLAUDE.md rule 1): `vendor/three-addons/`, of which only the glow, its three helpers and the reflector are used.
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

- A man or enemy behind cover is drawn through it as a flat **silhouette** in his side's colour:
  **from I5**, when they are figures. Until then they are counters on the sheet, which nothing covers.
- Tall terrain near the mouse, over the planned path or over the selected man **fades** until
  his hex can be read (I3): trees over 1.5 m and houses, a hex's worth at a time, by the hexes
  each stands before from the camera (`hiddenBy`). Hedges and targets do not fade.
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

- ISOMETRIC / PAPER on the BOARD button in the gear menu, and `?skin=iso` / `?skin=paper`. PAPER is the default
  until the operator says otherwise **(proposed)**. The choice lasts for the session (rule 9).
- Switching mid-game rebuilds the board from the same state: same turn, selection and undo.
  A show in progress (the drop, the garrison's walk) is ended, not replayed.
- If the browser cannot draw 3D (no WebGL), the game stays on paper and the menu says so.
- **France only until I7** (`"iso": true` in missions.json). Another mission is played on paper,
  the button greyed with its reason, and the view asked for comes back with France.

## The board contract

The game asks a board for everything through one list of calls, and **closed in I1**:

- `createBoard(frame, map, handlers)`: draws in `#board-frame`, the page's frame for whichever
  board is chosen, and frames itself. `handlers` has `onCancel` for right-click, as well as the hover,
  click and rollover handlers.
- `renderPieces`, `paintPlaces`, `paintClearHexes`, `resetBoardMemory` (each takes the board's
  `layers` first), `dropTimeline`, `diversionTimeline`, `canisterPopAt`, `pickDiversionLine`.
- `hexToScreen(layers, q, r)`: the hex's centre in window pixels, or null. Everything laid over
  the board (the alert pips, the time-pencil tin) places itself by this.
- `hexAtEvent(layers, event)`: the board's hex under the mouse, as `{ q, r }`, or null.
- `showWholeBoard(layers)`: undo any zoom (`F`). The paper board is always whole, and does nothing.
- `boardAspect(map)`: the board's width over its height, for sizing the spread. The iso board
  gives the paper board's, as it keeps its box.

`main.js` holds the board in force as `board` and calls only these. The iso board's module is
loaded only when it is chosen, so the paper view never loads 3D. `tests/board-contract.test.js`
checks both boards export the whole list and give the same shape, and that nothing outside the
boards and `?layout` reads the board's drawing. **A call added to one board is added to that
test's list and to both boards.** The counter key and the ? pages' scenes stay paper in both
views and are asked of the paper board by name.

`src/render-iso/` draws its own board: `camera.js` (the only place that knows how a
hex lands on screen; its setting is `data/iso/camera.json`), `ground.js`, `kit.js`, `shows.js` (the aircraft and canopies) and `board.js`. What lies on the sheet is
drawn by the paper board's own functions, which ask the board where a hex is; the counters' faces are the paper board's, shared from `src/render/counters.js`.

The ten places that assumed a flat SVG board, all closed in I1 (the first five were the plan's,
the last five were found while writing this file):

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
| `ghost` | the first move, shown | a faint copy of him walking a short path | I3 | yes |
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
| `strikeShow` | the knife, or the line cut | the stain; the exchange sparking | I3 | yes |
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
| `objectives` | each target whole, cut or destroyed; charge points; name; DESTROYED | I2 | yes |
| `charges` | a set charge and its stopwatch | I2 | yes |
| `droppedCharges` | a satchel on the ground | I2 | yes |
| `canisters` | the canister, its charges in orange dots | I7 | no |
| `parachutes` | the canopy on the ground | I2 | yes |
| `bodies` | ours or theirs; the stain of a knife | I2 | yes |
| `noises` | the ringed, labelled noise | I3 | yes |
| `scorched` | the scorch where a charge went off; none where a wreck burns (I4) | I3 | yes |
| `report` | this turn's bangs: flash, jolt, shock ring, BOOM! (smaller, above the fire); flame, sparks, smoke and light (I4) | I3 | yes |
| `speech` | the men's lines | I3 | yes |
| `selectedUnitId`, `selectedHex`, `hoverHex`, `phase` | selection, hover, and whether the drop is on | I2 | yes |

**A man is a piece, not a counter, but all his counter says must still be there.** On the
grey-box he is a token wearing the counter's face. From I5 he is a figure, and the counter's
facts (name strip, number, AP dots, charges) go on a small plate on the sheet under him
**(proposed)**.

## The maps in stills (I0b)

All five maps and a scale sheet (every object beside a man on a hex), built from the game's own maps
and `data/iso/terrain-art.json` by `tools/lookdev/build_maps.py`, into `docs/lookdev/maps/`:

```
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -noaudio --python-exit-code 1 --python tools/lookdev/build_maps.py -- --out docs/lookdev/maps
```

`--only france,sheet` renders just those, `--scale 50` smaller ones. **These set the look now**; I0's
four below still set the hours of the night, the blast and the train. The torch pools are the
rules' own hexes: save `--vision`'s output to a file and run `node tools/lookdev/check-vision.mjs`
on it. All 34 enemies matched on 20 Dec 2026.

**What the proportions showed, and the fix for each (proposed):**

| What | Fix | When |
|---|---|---|
| A man or enemy behind or inside a house is hidden | houses stand at the back of their hex, and he shows through as a silhouette | I2, I5 |
| Gunnerside's hall hides the hexes behind it | its back wall cut low, like a doll's house, and it fades near the mouse | I2, I5 |
| The telephone exchange and the Dakota are far bigger than one hex | kept: they are landmarks, with their own hex marked on the sheet | I2 |
| The duct fills its hex end to end | shorten it by a fifth | I5 |
| A charge is too small to see | its marker does the telling, as on paper | I2 |
| Trucks look blocky beside the aircraft | first to be remodelled on the airfield | I7 |
| Desert scrub is too slight to look like cover | half as big again, and thicker | I7 |
| Off the map, scrub and orchards run in columns | thrown wider the further out, in clumps that follow the wandering ground | done (I3b) |
| Ripples cover all the water alike | gather them under the moon | France pass |

## The look-dev stills (I0)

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

They set the hours, the blast and the camera; the look is now the maps' above. The models are stand-ins
(I5 makes the real ones). The torch pools are the rules' own hexes: the script copies
`visibleHexes`, and all eight enemies matched the game's when it was written.

**Not in them:** anything the player's hand draws (move range, plan, pips, labels, notes), which is
I2's and I3's to prove; and movement, so the shimmer, the flicker and the sparks are one frozen frame.
