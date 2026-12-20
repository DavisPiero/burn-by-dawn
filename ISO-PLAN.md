# Burn by Dawn — the isometric view (ISO-PLAN.md)

The operator's plan, agreed 20 Dec 2026, for a second way to draw the board: a lit,
animated 3/4 diorama, chosen as **ISOMETRIC** in the menu, beside today's paper board.
Same game: same rules, maps, missions, AI, scoring and tests. Only the board's drawing
changes. The full write-up, with the reasoning, is the operator's doc *Burn by Dawn —
isometric skin plan*; this file is the part Claude Code builds from.

**Until phase I0 folds it into SPEC.md, CLAUDE.md and ROADMAP.md, this file wins over
them where they differ on the iso track.** After I0 it is kept as history only.

## Decisions (the operator's, 20 Dec 2026)

1. **Tech: real-time 3D with Three.js.** One library, vendored as a single ES module file
   under `/vendor` (pinned version, no npm, no build step, `./run.sh` still runs it). The
   operator accepts that this breaks hard rule 1; I0 amends rule 1 to allow Three.js
   only. Anything further (post-processing add-ons, Draco/meshopt decoders, physics)
   still needs asking first.
2. **Camera: a 3/4 diorama**, steeper than true 2:1 isometric, looking north over the
   board. Whether the game camera is orthographic or a long-lens perspective is settled
   in I0's look-dev (the Blender script renders both).
3. **Order: the iso track comes before** the open M62 findings and Gunnerside's panels.
4. **Name: still *Burn by Dawn*.** ISOMETRIC / PAPER is a view setting, not an edition.
5. **One repo, not a fork.** Branches `i0-…`, `i1-…` per phase, merged to `main` behind
   the switch.

## The shape of it

- Both boards sit behind one **board contract**: `createBoard(container, map, handlers)`,
  `renderPieces(layers, state, view)`, `paintPlaces`, `paintClearHexes`,
  `resetBoardMemory`, `dropTimeline`, `diversionTimeline`, `canisterPopAt`,
  `pickDiversionLine`, plus two new calls, `hexToScreen(q, r)` and `hexAtEvent(event)`,
  and each board owning its own framing. A test checks both boards export the whole list.
- The paper board stays `src/render/board.js`. The iso board is `src/render-iso/`.
  Rule 7 holds for both: they read `(state, view)` and decide nothing.
- **The `view` object built in `main.js` (about 70 fields) is the parity checklist.**
  Every field gets an iso drawing; a table in `ART-ISO.md` tracks which are done.
- The switch: `?skin=iso` / `?skin=paper`, and ISOMETRIC / PAPER in the gear menu.
  Switching mid-game rebuilds the board from the same state.
- The right page, the cards, the roster, the readout, the log, sound, the ? pages'
  scenes and the counter key stay paper in both views for now.
- **Maps play in both views.** `data/iso/terrain-art.json` maps each terrain id to its
  model, variants, art height and lights; a map file may carry an `iso` block (set
  pieces, props, a light preset) that the rules never read. Anything without iso art
  draws as a plain prism of its art height, so a new map is never broken, only plainer.
  A test checks every terrain id in every map has iso art or is listed as fallback, and
  that no rule reads art heights or `iso` blocks.

## The seams to close (phase I1)

Outside `board.js`, only these assume a flat SVG board:

1. `main.js` `flyAlertPips()`: `svg.querySelector('g[data-q=…]')` → `hexToScreen`.
2. `main.js` `clickThroughCard()`: reads `data-q`/`data-r` off the DOM → `hexAtEvent`.
3. `main.js` sets the SVG `viewBox` from `boardPixelBounds(map)` → the board frames itself.
4. `render/ui.js` `renderLessonArrow()` and the timer tin anchor with `axialToPixel` and
   the SVG's matrix → `hexToScreen`.
5. `dropTimeline` / `diversionTimeline` lengths: already asked of the board; each board
   reports its own.

## Phases

Each ends at a gate the operator signs off. France (the rail bridge) goes all the way
through first; the other missions and the course follow in I7.

| Phase | What | Gate |
| --- | --- | --- |
| **I0** Spec and look-dev | `ART-ISO.md` (a new SPEC §11 file: camera, mood, the light rig, how each `view` overlay reads on 3D ground, what stays paper, the parity table); CLAUDE.md rules 1 and 8 amended; ROADMAP.md and STATE.md updated. Look-dev stills of the bridge at turns 1, 10 and 18, and a blast, from `tools/lookdev/build_board.py` (operator and Claude, in Blender). | The operator approves the stills and the spec. |
| **I1** Close the seams | The five seams above; the skin switch; the contract test. No visible change. | All tests pass; the balance bot's numbers byte-identical to M62's. |
| **I2** Grey-box, playable | Three.js vendored; the camera; hex prisms by terrain at art heights; token counters; hover, click and select by raycast; reachable, plan with risk pips, vision, routes, objectives, exfil as ground decals. | France plays start to finish in iso, nothing missing from the readout; switching views mid-game works. |
| **I3** Readability parity | The rest of the `view` fields; silhouettes through cover; tall terrain fades near the cursor; zoom; a 90° rotate if keys are free (TURNS.md); fits 1280×800. | A playtest (`docs/PLAYTEST.md`) where every risk reads as well as on paper. |
| **I4** Light | Moon key, sky and haze driven by the turn and `DAWN`; lanterns and searchlights matched to vision; muzzle flashes; blasts that light the scene; fires that keep burning; a light grade and grain. One shadow-casting light, other lights capped. | In-game frames match the I0 stills. |
| **I5** The France kit | France's terrain tiles, the bridge, the six men, the garrison, the Dakota, the train, canisters and chutes, from Blender as `.glb`. | France plays fully dressed. |
| **I6** Animation | Men at 190 ms a hex, the garrison at 480 to 300 ms by alert (ART-PLAY.md); crouch, knife, shoot, plant, swim, hit, die; the drop and diversion flyovers; the train and the boat. | A recorded playthrough the operator is happy to show. |
| **I7** Widen and polish | Desert, Italy and Norway kits; the course and its lesson arrows; performance on a mid-range laptop and over GitHub Pages; whether the right page is restyled. | Every mission plays in both views; the new-map checklist is in SPEC. |

## Assets

- One master `.blend` per theatre; a collection per terrain id named exactly as in
  `terrain.json`, with variants (`hedgerow.v1`). The hex is the unit, origin at its centre.
- Set pieces named by objective id. One rig for the six men, one for the garrison, kit
  variants per theatre (as `assets/enemies/<kit>`). Clips named as actions: `walk`,
  `crouch`, `knife`, `plant`, `shoot`, `swim`, `hit`, `die`.
- Lights as empties named `light.lantern`, `light.search`; emissive windows.
- An exporter writes `assets/iso/<theatre>/*.glb` and regenerates `data/iso/kit.json`;
  the asset test reads it. Under ~15 MB per theatre; no compression decoders unless size
  forces it.
- All existing painted art (title cards, panels, portraits, paper) stays in both views.

## Blender is shared

The operator runs several Blender projects on the same Mac through the Blender MCP.
**Never drive Blender through the MCP for this project unless the operator has said, in
that session, that Blender is free for Burn by Dawn.** Prefer running
`tools/lookdev/build_board.py` and the exporter in a separate Blender instance or
headless (`blender -b -P …`), so an open scene is never touched.
