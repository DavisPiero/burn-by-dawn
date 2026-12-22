# DECISIONS

Append-only. One line per non-obvious choice, newest at the bottom. Never rewrite or
reorder existing entries.

Entries before M60 are in `DECISIONS-ARCHIVE.md`, moved there unchanged (M0 to M39 at M48c,
M40 to M43 at M48l, M44 to M48l at M49b's sign-off, M49 to M49e at M58e's sign-off, M50 to M55c at M60, M56 and M57 at I0b, M58 to M58e at I3b's sign-off, M59 to M59d at I3). When this file passes about 200 lines again, the oldest phase goes the
same way.

Format: `YYYY-MM-DD | M<n> | decision — reason`

---

2026-10-19 | m60 | MISSION-GUNNERSIDE.md (517 lines) split before the work: "Telling the player", "Comic panels", "Its pictures" and "Its sounds" to MISSION-GUNNERSIDE-WORDS.md, one file for everything the player reads, sees and hears (401 and 132 lines)
2026-10-19 | m60 | The operator's calls: Gunnerside playable at the end of M60 (from the contents page, its panel wired before it is painted); its art prompts written first (Priority 31: contents panel, title card, Halifax, landing), as they were painting at once; the title painting (Priority 29) marked done
2026-10-19 | m60 | Every new piece is a mission word or keyed to a rule only Gunnerside has (`confirmShot`, `scoring.cleanNoShot`), never a check of which mission is on, so the other three read and sound as they did (tests say so): `words.ordersLine`, `firstTurn`, `firstShotHeard`, `diversionDevice`, `diversionVerb`, `diversionWorked`, `diversionSpent`, and the mission's `cues`
2026-10-19 | m60 | The first turn's line goes under the hint, not in its place: as a hint it would have pushed out the parachutes' (pack them before a patrol finds them), which matters as much on the snow
2026-10-19 | m60 | The hint before the first shot (a gunner who could fire now, and what it costs) shows on any turn until the first shot, not only on turn 1, next after a charge about to blow, as the spec orders the hints
2026-10-19 | m60 | The gun's cost in red: "2 AP +6" under Suppress or Fire back (the man's own, through his onFire: Speers's +5), the rollover's last line in red, the enemy's hover row in red; "heard everywhere" worked out as gunfire heard as far as the board is wide. No line of Speers's own on Cool Head: his particulars already say gunfire alert 6 → 5, and a line for one named man is rule 6's business
2026-10-19 | m60 | Speers's line is "Bren stays slung", not the spec's "Sten": his gun is a Bren in his portrait and every line he has. Barrow's tracks line is one of his onLand three: no dialogue moment for laying prints, and making one would be engine work for a line
2026-10-19 | m60 | The leader's "radio" was in code in four places (his particulars, his rollover label, the diversion card's line and heading); now the mission's device and verb, defaulting to the radio and "call", so France and the rest are unchanged
2026-10-19 | m60 | Its sounds made in code: the echo (the burst coming back three times, duller, over a low roll), the flare (pop, rising hiss, fizz) and wind; a mission's `cues` map puts its own in place of the usual (suppress → shotEcho, drop → dropWind). The kill's silenced shot has no echo. No music of its own: the title music, as the course; a track asked for in Priority 32
2026-10-19 | m60 | echo, flare and wind are fetched at load like every sound and 404 until recordings come (three quiet misses in the network log, as the winter portraits'); harmless, left
2026-10-19 | m60 | A five-mission contents card ran 103 px off its foot at 1280 x 800 (hidden while the fifth was a stamped draft, measured on main too): the panels 150 x 100 to 120 x 80 and the lines' padding 7/8 to 4 px, and it fits with the Gunnerside panel in. The operator's look, to be checked by them
2026-10-19 | m60 | A picture that will not load (a panel not painted yet) no longer puts up the "A script failed to load" box; only a script does. Found because Gunnerside's contents panel is wired before it is painted
2026-10-19 | m60 | The wording sheet's Gunnerside lines are one new section, O, 99 lines, rather than threaded into A to N, so the new mission can be reworded in one sitting; its sources are listed the same way
2026-10-19 | m60 | Measured unchanged: Gunnerside naive Normal 200 seeds 87/92/79, as M59b (words and sound only); 282 headless tests, 285 in tests.html
2026-10-19 | m60 | The operator's contents panel and title card for Gunnerside in (BURN BY DAWN painted in, so no lettering flag); the game's copies 480 x 320 and 1600 x 400 at quality 85, the originals kept as `_full`; five missions still fit the contents card with the panel in
2026-10-19 | m60 | ART-PROMPTS.md cut to what is still to make (the operator's: it took too long to scroll to the open ones): the 27 items done, set aside or supplied (Priority 11's sounds, all in since M21c) moved unchanged to ART-PROMPTS-ARCHIVE.md; the open ones first (31c, 31d, 30, 32), then the optional (21, 17, 18), then how to use it, the style block, Later and what Claude draws; 1,200 lines to 432
2026-10-19 | m60 | M60 signed off by the operator ("sign off, merge and push") and merged
2026-10-19 | m60b | The operator's rewording of Gunnerside carried back from the wording sheet's section O: the runs' descriptions, the panels' captions, the men's lines; "tread,lads" given its space, and their "MORKGJELET GORGE" kept as MØRKGJELET, as the map spells it
2026-10-19 | m60b | The operator swapped two ratings (O59, O60): 30 is NOT A SHOT FIRED and the top, 35, LIKE GHOSTS; the lowest band HEARD FOR MILES
2026-10-19 | m60b | START HERE taken off the contents page (the operator's: The Practice Ground's name says it): the whole feature went, not only its word, so no drawing, layout entry or check is left for something nothing uses: missions.json `flag`, layout.json `contents.flag`, the stamp's style, its tests
2026-10-19 | m60b | The operator's shared Dakota panel in: a 900 x 600 copy at quality 80, the original kept as `_full`; it shows in every mission at START GAME, Gunnerside too until its Halifax is painted; ART-PROMPTS.md Priority 30 to the archive
2026-10-19 | m60b | M60b signed off by the operator ("merge it and push") and merged
2026-10-25 | m60c | The operator's Halifax and landing panels for Gunnerside in (900 x 600 copies at quality 80, the originals kept as `_full`); Priority 31 done and moved to the archive
2026-10-25 | m60c | The operator's flare recording held two takes; the first, longer one (1.71 s) cut, faded 0.4 s out and levelled to RMS 0.15 as their other recordings were, AAC 64 kbps: it is shorter than the 2.5 s made flare, but the whole of one flare
2026-10-25 | m60c | The operator moved the style block to the top of ART-PROMPTS.md as the "core prompt"; the copy under "How to use this" now points to it, so there is one copy to keep true
2026-10-25 | m60c | M60c signed off by the operator ("signed off", at the session's wrap) and merged
2026-10-25 | m61 | Comic panel triggers are a `when` on a `comicPanels` entry, one of four (firstEnter, firstShot, objectiveDestroyed, outcome) in src/panels.js, pure and tested; the Dakota, landing and success keep their own moments, so nothing that was there changes
2026-10-25 | m61 | firstEnter reads each man's trail (every hex entered this turn), checked after every action: passing through counts, landing on the ground does not (the operator agreed)
2026-10-25 | m61 | The first-shot panel waits 1.6 s, the burst and its three echoes; a panel for a bang or an ending waits the blast's hold, as success already did (the operator agreed)
2026-10-25 | m61 | The first shot is state.firstShot, what the back page counts: a silenced kill sets it too, as it costs NOT A SHOT FIRED; so the panel can follow a kill, whose caption says "the shot rang"
2026-10-25 | m61 | Panels due while one is up wait in a queue and show in turn after each dismissal; before, a second panel cancelled the first still loading
2026-10-25 | m61 | Panels tip left 4°, right 4°, left 3°, right 3° in turn through a game (the operator's: not always the same angle); a fixed order, not random, so no draw on rng.js and no two in a row alike
2026-10-25 | m61 | Contents card across the whole table, 980 wide, masthead 8:1, entries closer, panels 138 x 92 (the operator's: bigger card); 150 x 100 measured 57 px over the card at 1280 x 800 with any width, so 138 x 92 is the largest that fits
2026-10-25 | m61 | Captions guessed for the bang and failed panels (O63d, O63e); failed kept neutral on the hall, as a night can fail with it blown; one painting for failed and withdrawn
2026-10-25 | m61 | M61 signed off by the operator ("merge it, push main and delete the branch") and merged
2026-11-01 | m62 | A gap hunt asked for by the operator ("find the gaps I haven't thought of"), five agents: fixes only, no change to rules, balance or look; the bot's numbers byte-identical to M61 on all four missions (naive Normal, 40 seeds)
2026-11-01 | m62 | tools/soak.mjs plays random legal games with invariants checked after every action and the state frozen against rules that mutate it; known cases are counted, --strict fails them. 31,800 games, 2.5 million actions, 0 failures
2026-11-01 | m62 | A man leaving along two exfil hexes drops his charges on the last hex short of it, as M13b intended: on the exfil, anyone fetching them went out too
2026-11-01 | m62 | Five lines corrected against the rules as resolved per mission and level; tests/claims.test.js holds words to data. Knife and Kill name the reserve only where it cannot be killed: the aqueduct's can
2026-11-01 | m62 | The build-line test accepts the latest, previous or next milestone, as the build is bumped before its row is written
2026-11-01 | m62 | Help, layout and the build line are optional: a failure warns in the console and the game goes on; the "never started" box waits 30 s, not 3, and clears when the game starts; a stalled font is capped at 8 s
2026-11-01 | m62 | Sounds are fetched after the pictures and the clipboard only for the course, so a slow line does not hold up the page; assets.test.js is node-only and checks every path against git, case exact: GitHub Pages is case-sensitive, a Mac is not; unpainted files are listed there
2026-11-01 | m62 | A click beside a comic panel only dismisses it, except on the back page, whose buttons stay live: End turn could be pressed behind a panel
2026-11-01 | m62 | Passed lessons live outside `course`, for the session: they vanished after visiting another mission. Shows, the timer tin and focus are cleared between games; buttons blur on click, so Enter cannot press the last one again
2026-11-01 | m62 | The seed link carries the mission as well as the level: it replayed France from any mission
2026-11-01 | m62 | M62 signed off by the operator ("Sign off") and merged
2026-12-20 | i0 | The isometric view, the operator's (ISO-PLAN.md): real-time 3D with Three.js, a 3/4 diorama, beside the paper board and not a fork, still called Burn by Dawn; it comes before the M62 findings and Gunnerside's panels
2026-12-20 | i0 | Rule 1 allows Three.js alone, one pinned file under /vendor, imported only by src/render-iso/: its own add-ons still need asking for, and the paper view must run without it
2026-12-20 | i0 | Rule 8's counterpart is src/render-iso/kit.js, the one file that knows the iso art; markers and lettering over the 3D board still come from theme.js, so they are not drawn twice
2026-12-20 | i0 | ART-ISO.md's parity table lists every field of `view` (103, not the plan's 70) and what the board reads straight from `state`, which the plan did not count and is half of what is drawn
2026-12-20 | i0 | The light runs on how far through the night it is, not the turn's number: the nights differ in length (France's is 16 turns, so the plan's turn 18 does not exist there). It needs a new view field, `night`, in I4
2026-12-20 | i0 | Light never hints at detection: the rules have no light in them, so only the vision tint says what an enemy sees
2026-12-20 | i0 | Five more places assume a flat SVG board than the plan's five: the spread's sizing, the sprites kept inside the board's SVG, rollovers' anchors, right-click, ?layout. All go into I1
2026-12-20 | i0 | Q and E cannot turn the iso board between them, as is usual: E passes a charge. Q alone, a quarter turn a press, is proposed
2026-12-20 | i0 | The look-dev stills are rendered by a separate headless Blender from factory settings, never the MCP; the starting cube and lamp are cleared first, as they would stand on the board. The same frames were also rendered orthographic, to settle the camera
2026-12-20 | i0 | ROADMAP.md's finished items (M55, Gunnerside) moved to ROADMAP-ARCHIVE.md
2026-12-20 | i0 | Perspective, the operator's ("looks better and clearer"; orthographic squashed the hexes), through a long lens, with orthographic kept as a fallback: so all placing goes through hexToScreen and hexAtEvent
2026-12-20 | i0 | The iso look is the paper board's print built as a model, the operator's brief: its palette, an ink line, halftone in the shade only, with light and effects added. This replaces ART-ISO.md's first draft, which had no outlines and no dots
2026-12-20 | i0 | Night is a clear full moon, the operator's: never a struggle to see. The first stills' turn 1 and 10 were too dark
2026-12-20 | i0 | Torchlight shows what the garrison sees, the operator's: it replaces "light never hints at detection" above. Its pool is exactly visionById's hexes with an edge, so the light cannot lie
2026-12-20 | i0 | The moon is in the north-west so shadows fall down and right, as the paper board prints them, and the water catches it toward the player
2026-12-20 | i0 | build_board.py rewritten for four stills, the blast among them, on France's real turns (1, 5, 10, 15); the first set and the orthographic ones deleted
2026-12-20 | i0 | `Claude outputs/` is git-ignored, the operator's: scratch pictures, not the project's
2026-12-20 | i0 | The land moves a step from the paper palette toward real colours, the operator's: lit, the print's colours looked like painted card. The print's colours stay for what carries meaning (overlays, counters, markers)
2026-12-20 | i0 | Simple rounded models over fine detail, the operator's: a comic book brought to life, not a CGI photograph. Also less to make in I5
2026-12-20 | i0 | Hexes are bevelled tiles on rolling ground, and the bevel is the grid, the operator's: drawn-over hexes on level ground looked flat. Roads are sunk, and the water is about 1 m below its bank
2026-12-20 | i0 | Iso hedges are joined by the paper board's hedgeTree and melted into one leafy mass: lumps strung hex to hex looked sharp, and joined every neighbour into triangles
2026-12-20 | i0 | The natural colours, wide bevels and strong roll of the entries above were too much, the operator's ("garish", "very cgi", "we've lost the pastel appeal"): back to pastels with a small part of each. The low water stays
2026-12-20 | i0 | The hex bevel is a crisp chamfer of about 0.15 m, the ground's swell about 0.25 m at most: wide rounded bevels with smooth shading are what read as CGI
2026-12-20 | i0 | Iso trees and hedges are shaded in four soft-edged flat steps, not a smooth gradient: closer to printed colour
2026-12-20 | i0 | I0 signed off by the operator: the spec and the four stills. Lines still marked (proposed) stay guesses, confirmed in the phase that builds them
2026-12-20 | i0b | The iso world is realistic and cinematic, the operator's: the ink line, Ben-Day dots and flat-stepped shade of I0 are dropped from it. The pastels, fine hex chamfer and low water stay
2026-12-20 | i0b | Past the map's edge the land runs on, dimmer and without the hex grid, into haze: a fog of war would say something is hidden there, and nothing is
2026-12-20 | i0b | Iso terrain looks live in data/iso/terrain-art.json by terrain id, with each map's changes under `maps`: a road was green grass on the snow and the sand until it took the map's own ground
2026-12-20 | i0b | Past the edge the hexes are forgotten: the edge's ground is drawn straight out and made to wander. Repeating the edge hexes gave scalloped banks and a lattice of roads
2026-12-20 | i0b | A light on the men and enemies only, in the iso stills: lit by the moon alone they were black shapes
2026-12-20 | i0b | DECISIONS.md passed 200 lines: M56 and M57 moved unchanged to DECISIONS-ARCHIVE.md
2026-12-21 | i0b | I0b signed off by the operator: the proportions and the land past the edge. Its fix list in ART-ISO.md stands as proposed
2026-12-21 | i0b | Three.js post-processing add-ons allowed from I4 for the glow, grade and grain (the operator's): the stills' finish needs them, and they beat writing our own shaders
2026-12-21 | i3b | The iso look is an elaborate tabletop war game by moonlight, the operator's: the miniature feel from shallow focus past the edge and felt-like ground, with no table edge drawn
2026-12-21 | i3b | Three.js's Reflector add-on allowed at low resolution for the water, the operator's: the shore looked composited without reflections
2026-12-21 | i3b | The pieces' own light extends to objectives, and the play area stays sharp with focus falling off only past the edge: the stills' f/0.1 focus and wide bloom blurred the men
2026-12-21 | i3b | The stills' moon stood 34 degrees up against the spec's 43: a script fault, raised to 43, which shortens the shadows the operator found too long
2026-12-21 | i3b | Gunnerside's second row of buildings up, and the bottom row, hide the approach to the hall (the operator's): to be lowered or cut low in the maps pass
2026-12-21 | i3b | The night moon dimmed (key 5.9 to 4.8, 4.2 to 3.5 late) and cooled toward blue (the operator's: too bright, too warm); the stills come out about 9% darker
2026-12-21 | i3b | Torchlight tinted by the ground's brightness, not its colour, and burned at about half the strength: green under amber made olive, and the AgX curve bleached anything brighter to sand, which is why turning them up never helped
2026-12-21 | i3b | The night moon 20% dimmer again (3.85, 2.8 late) and bluer (the operator's): against ART-ISO's "tinted, never coloured", put to the operator
2026-12-21 | i3b | The moon is a far spot (600 m) on the board's centre, squashed by its height so its pool is round, full light only near the middle and dark at 1.35 board corners (the operator's spotlight); this dims the board's own edge hexes, against ART-ISO rule 3, put to the operator. By dawn the pool opens four times wider so the sun lights evenly
2026-12-21 | i3b | The moon's pool is the board's own ellipse (the spot rolled and squashed to land it so), full light on every hex and dark at 2.1 ellipses: the operator chose the fade past the edge only, keeping rule 3
2026-12-21 | i3b | The penumbra past the board is a darkening in every material by distance from the board's box (45% over 14 m, a quarter of that by dawn), with the moon's pool widened to clear the corners: the operator liked step 4's dark surround, and this gives it without dimming the board's edge hexes (rule 3). The blue moon kept (the operator's); ART-ISO's tint line reworded
2026-12-21 | i3b | The airfield keeps the same blue moon as the other maps (the operator's: it reads fine)
2026-12-21 | i3b | Three checks on every look-dev still (tools/lookdev/checks.py, --checks), to fix the cause of three repeated notes: a squint copy (an eighth the size, grey), a contrast number per piece, and the hexes hidden from the camera
2026-12-21 | i3b | Contrast is the WCAG sum on the graded frame, bar 3:1 (the operator's), figure and counter measured apart: averaged together, a bright rim and a dark man came out the ground's own brightness
2026-12-21 | i3b | A hex counts as hidden only by what stands on other ground, over half its seven sample points: a wood hidden by its own trees, or by the next wood hex's, is by design
2026-12-21 | i3b | First readings, full size: in France 16 of 17 pieces are under 3:1 (the men 1.5 to 2.2, their counters 1.0 to 1.7); in Gunnerside 3 of 15, and 22 hexes behind the plant's bottom rows more than half hidden
2026-12-21 | i3b | Tried and reverted: the counters' rims glowing twice as strong and the men's own light doubled. The figures are dark on lighter ground, so light brought them toward it (France's men 1.5-2.2 to 1.1-1.7; Gunnerside 3 pieces under the bar to 10), and the thin rims barely moved the counters or the picture
2026-12-21 | i3b | Counters tried with a paper face on every side, a rim twice as wide (0.30 m) in the side's colour (army green, leader blue, garrison red) and a thin ink ring between (the operator's ask): each figure now stands 3.3-4.8:1 against his own face, over the bar on both maps. Against ART-ISO's green or ink chit with a paper or red rim, so (proposed) until the operator says
2026-12-21 | i3b | checks.py gained a third contrast number, the figure against his own counter's face: the ground round a piece never measured what a paper face is for
2026-12-21 | i3b | The paper counters kept (the operator's), with the army-green rim lightened to #86A452 and given a little glow: at #55683A it melted into France's grass. Ours now 1.6-2.5:1 against the grass (were 1.0-1.8), the figures 3.6-4.8:1 against their faces. ART-ISO's counter line rewritten; `chit` and `chitdark` dropped from terrain-art.json
2026-12-21 | i3b | Gunnerside's plant walls cut low as a model's cutaway (1.5-1.75 m, was 3.3-4.3 m), snow on the cut, lit windows running up into it, machines inside, the lamp within: from 38 degrees up a full-height wall hid the hex behind it whole. The plant's 22 hidden hexes go to none; 5 remain on the map, each just over half (barracks, bridge, rocks, ground, the gorge lip)
2026-12-21 | i3b | On the board, a tree on a hex with open ground behind it (north, away from the camera) is grown at 0.65 and 0.6 m forward, and at 0.5 and 0.8 m forward before ground that drops away (a gorge side): every map, as a rule of the stills, not Gunnerside alone. France's hidden hexes 1 to 0
2026-12-21 | i3b | The airfield's wire a triple concertina (two coils side by side on the sand, one on them, each loop a little out of true) on pairs of iron pickets: the double coil on wooden posts read as a spring. A guess at the operator's note "the airfield's roads and wire", which said no more
2026-12-21 | i3b | The airfield's roads darkened from #C9AE82 to #8F7756, worn by tyres, and its strip toned from #D3BE98 to #C2AA80 with more sand in it: under the moon both read as white paint. Same guess
2026-12-21 | i3b | Off the board, scrub, shrubs, olives and orchard trees are thrown wider the further out (1 m + 0.5 m a ring), kept only where the wandering ground drawn there is still theirs, and gathered in clumps by a noise field: grown on the edge hexes carried straight out, they ran in columns (the operator: make it more natural). The airfield also grows scrub sparsely on the open sand out there, in the same clumps (`wild` in its map entry)
2026-12-21 | i3b | The aqueduct in two tiers (the operator's): the six tall arches below as before (to 4.5 m), twelve small ones above (to 6.9 m), its end blocks raised to match. Through the arches the hexes behind still show: 1 to 3 hexes on the map just over half hidden, none by it
2026-12-21 | i3b | Olives planted in rows across the hillside (every 2.6 m along a row, rows 4.5 m apart, about one spot in eight left empty), about two trees a hex where there were four (the operator's: fewer, in rows); off the board the rows thin in the same clumps as the scrub
2026-12-21 | i3b | Terraces are steps: the ground behind each terrace wall raised 1.05 m, held by a dry-stone wall of five courses facing the valley, the wall and step running on 3 m past the hex and sinking into the hillside (the operator's: tall walled terraces). Low walls through the hex's middle read as fences
2026-12-21 | i3b | The ground rises up to 3.2 m toward each end of the aqueduct, fading 8 to 22 m out, so it spans a valley; mountains (up to 16 m, `mountains` in the map's entry) climb past the north edge from 6 m out. Both are the stills' own shaping, not the hexes' heights
2026-12-21 | i3b | The exchange's glow (the operator's): a spot behind each lit window, aimed out and down, throws its own warm patch on the ground before the house; a lamp burns over the door, and a soft unshadowed light hangs round the front. At first strength (70 W) nothing showed at the night's exposure; at 260 W a window the pool reaches the gun pit and stays amber
2026-12-21 | i3b | The exchange's glow approved by the operator: every map of the maps pass now seen and kept
2026-12-21 | i3b | The blue moon kept against ART-ISO's "tinted, never coloured", and dropping I0's ink line and dots, both confirmed by the operator at sign-off
2026-12-21 | i3b | France at night (`Claude outputs/i3b_maps/france_after.jpg`) is the frame I4's in-game light is judged against (the operator's)
2026-12-21 | i3b | I3b signed off by the operator and merged
2026-12-21 | i1 | The contract's new calls take the board's `layers` first (`hexToScreen(layers, q, r)`, `hexAtEvent(layers, event)`), as every other drawing call does; ISO-PLAN wrote them without, loosely
2026-12-21 | i1 | `boardAspect(map)` joins the contract for sizing the spread (seam 6): the iso board keeps the paper box (ART-ISO.md), so it gives paper's, and the contract test checks the two match on every mission
2026-12-21 | i1 | `createBoard` takes a frame, `#board-frame`, wrapping the paper board's svg (the operator's yes to the recommendation): the size rules moved from `#board` to the frame, and the page's boxes measure the same to a tenth of a pixel
2026-12-21 | i1 | The sprites, their halftone patterns and the print CSS live in `#sprites` at the top of the body, made afresh where the board used to make them (seam 7). Hidden by size, not `display:none`, which would stop their patterns painting
2026-12-21 | i1 | Right-click cancel is the board's: `onCancel` in its handlers, set as `oncontextmenu` so a board built again on the same svg does not stack listeners (seam 9); the hex mouse-leave likewise
2026-12-21 | i1 | The time-pencil tin measures a hex's radius on screen as the step to the next hex over √3, through `hexToScreen`, so it holds under any projection; it lands on the same pixel as before at seven hexes tried
2026-12-21 | i1 | Until I2 the iso board is a stand-in that hands every call to the paper board (the operator's yes): `?skin=iso` switches boards and looks the same. No ISOMETRIC in the menu until I2, as it would change nothing
2026-12-21 | i1 | The iso board is loaded with `import()` when chosen; if it fails, the game stays on paper and says so in the console (the no-WebGL message comes with I2). `?layout` always opens paper
2026-12-21 | i1 | A mid-game switch (`switchSkin`, not yet on any control) ends what is showing, as a restart does, which also drops a hover's ring (a log line's hex) until the mouse moves again: interface memory, not state. Turn, selection and undo are kept
2026-12-21 | i1 | Checked: the page's markup and every box identical to main's at the drop, landing, selection and hover (seed 7, France; the throbs' clock-set delays aside), with `?skin=iso` too; the bot's output byte-identical to M62's (four missions, careful and naive, 100 seeds); 312 browser tests and 328 headless pass
2026-12-22 | i1 | I1 signed off by the operator and merged; next I2, planned first
2026-12-22 | i2 | The plan's five recommendations accepted by the operator: a steeper camera chosen from stills, Three.js 0.170.0, the goods train brought into I2 as boxes, ISOMETRIC on France only until I7, counters standing upright on a coloured base
2026-12-22 | i2 | Three.js 0.170.0 (`three.module.min.js`): the last version that is one file; from 0.171 the library is split in two, which rule 1 does not allow. Checked against npm's published hash
2026-12-22 | i2 | The counters' drawing moved from `render/board.js` to `render/counters.js`, for both boards. The paper board's markup is byte-identical to main's at the drop, landed, a man selected, a hex hovered and an enemy hovered (seed 7, France, the throbs' clock-set delays aside)
2026-12-22 | i2 | Counters shrink with the hexes toward the back (about 86% on the far row), a fixed share of the hex, so far men do not outgrow their ground
2026-12-22 | i2 | An enemy's facing stays the paper counter's red wedge outside his counter: drawn on the ground it was hidden behind an upright counter when he looked north
2026-12-22 | i2 | Every tree, house and hex is baked into one mesh with its colours on it, and the picture is drawn only when something changes, so a still board costs nothing
2026-12-22 | i2 | `terrain-art.json`'s map entries carry the map's own name, which is how the game finds its look (a loaded map does not know its file)
2026-12-22 | i2 | The camera is at 50 degrees, the operator's pick from stills at 38, 45, 50 and 55: the higher angles use the space better, and 50 keeps more form than 55
2026-12-22 | i2 | Both boards' outlines, routes, pips, names and markers are drawn by the paper board's own functions, which ask `layers` where a hex is, so the two views cannot drift apart. Paper's markup is identical to main's at eleven moments of a France game (seed 7), and the bot's output byte-identical (four missions, careful and naive, 100 seeds)
2026-12-22 | i2 | Colour on the ground is stronger than paper's (about double), because the night ground is darker than the page
2026-12-22 | i2 | The man picked is drawn over the other counters, and the one under the mouse over him: at 50 degrees bunched men still cover each other's names
2026-12-22 | i2 | The view asked for is kept from mission to mission; one not drawn in 3D yet (`iso` in missions.json) is played on paper and its BOARD button greyed with the reason
2026-12-22 | i2 | Brought forward from I3 because they came free with the shared drawing, or the readout names them: the "!" and cries, the crosshair on a man under fire, and the dashed outline of what an enemy sees next turn
2026-12-22 | i2 | The operator likes the grey-box as a possible view of its own, the "Euro game" version: parked in ROADMAP.md, and I4 and I5 must add their light and kit beside the plain ones
2026-12-22 | i2 | `run.sh`'s server now queues 128 waiting connections, not Python's 5: the game asks for dozens of files at once and any dropped showed "A script failed to load" (the operator hit it; a burst test lost 469 of 840 requests before, none after)
2026-12-22 | i2 | I2 signed off by the operator and merged; next I3, planned first
2026-12-22 | i3 | The quarter turn (`Q`) dropped and silhouettes moved to I5, both the operator's with the plan: turned, the board shrinks a fifth, and counters on the sheet cannot be hidden
2026-12-22 | i3 | On zoom everything grows together, lettering too, not "one size whatever the hex": otherwise notes drift from what they point at
2026-12-22 | i3 | Zoom is a window on one fixed picture, so where a hex is on the sheet never changes and every marking works zoomed for nothing
2026-12-22 | i3 | The board goes whole again by itself when the turn passes or an aircraft comes, so the garrison never acts out of frame
2026-12-22 | i3 | Trees and houses fade by hex; hedges and targets do not: hedges are low, and a target is what the player is looking for
2026-12-22 | i3 | The Dakota is a plain model at 9 m, with a shadow, not at a true height: clear of the trees, and near enough to read as over its line
2026-12-22 | i3 | The pen's rings have paper round them on the iso board only: the green one was lost on dark grass
2026-12-22 | i3 | The rails over a bridge belong to the bridge: in I2 they stayed up over the wreck, and the primary looked whole
2026-12-22 | i3 | A target whose line was cut stands with its windows dark; it had been drawn as a burnt heap
2026-12-22 | i3 | A board just made takes the last bang as seen: switching views mid-game had replayed it, on paper too
2026-12-22 | i3 | The "boat is not in" outline moved to I7 with the boat: France has none
2026-12-22 | i3 | I3 signed off by the operator and merged; its guesses (zoom to 2.5, the board going whole by itself, the low Dakota, paper round the rings) stand unless changed; next I4, light
2026-12-22 | i4 | The operator's go-ahead settled three things: torches are the stills' amber with a thin edge kept, the plain look stays behind `?light=plain` with no button yet, and the water always moves
2026-12-22 | i4 | I4 is judged on light and colour only: leaves, grass and figures are I5's, so "frames match the stills" could not be met
2026-12-22 | i4 | Only five add-on files vendored (the bloom pass, its three helpers, the reflector), from Three.js's r170 tag, changed only where they import `three`; the rest of the finish is two small shaders of our own
2026-12-22 | i4 | The colour laid on the ground is drawn after the finish against the picture's own depth, so a red hex is the same red at any hour and still hides behind what stands on it
2026-12-22 | i4 | Torches multiply the ground's own brightness over a mesh of exactly the seen hexes; a real lamp would have lit hexes he cannot see
2026-12-22 | i4 | Lamps are fixed in number and turned to nothing, never added: Three.js rebuilds every shader when the count changes
2026-12-22 | i4 | The key light jumps from moon to sun while faint: mixing their bearings swept it round through the south
2026-12-22 | i4 | The glow is worked at half size: it was almost half the cost of a frame and looks the same
2026-12-22 | i4 | BOOM! is smaller and stands over the fire on the lit board, and no soot is printed where a wreck burns: both hid the flames
2026-12-22 | i4 | From the I3 check: BREAK CONTACT! is placed from the ground on the iso board, the exchange's stamp moved below it (`stamps`), and the last turn's log is headed END OF TURN 16, on paper too
2026-12-22 | i4 | Where several enemies see a hex it is lit by the brightest torch, not by all: six added up burnt the bridge white and hid its name
2026-12-22 | i4 | Torches keep most of their strength at dawn, though lamps fade: they are the garrison's sight, and it must read on the last turn
2026-12-22 | i4 | On the lit board the canal's name has the desert stones' ink halo and a dropped charge a paper edge: both were lost, one on glinting water, one on dark ground
2026-12-22 | i4 | Signed off by the operator from the report, without time to play it, so that work can go on: notes on the light may still come
2026-12-22 | i5 | France's land is grown in the game from the map, not exported from Blender: hedges, banks and roads flow across hexes and tiles would show seams
2026-12-22 | i5 | The ground's grain is one small repeated picture, not worked out at each point: cheaper to draw, and it looks the same
2026-12-22 | i5 | Dirt and stones are warmed in `light.json`: true to their colour, moonlight turned the roads mauve
2026-12-22 | i5 | A low lip of ground stands where open water begins: the marsh lies lower than the canal, whose water ended in the air
2026-12-22 | i5 | The turn heading is smaller on the last turn, on paper too: with DAWN added it pushed the ? off the page at 1280 wide
2026-12-22 | i5 | Part 1, the land, signed off by the operator; each part of I5 merges on its own, so main always has the latest agreed look
2026-12-22 | i5 | Part 2 agreed: bodies wait for part 3 so they match the men, the exchange and dump get wrecks of their own, and the bridge is shown before the rest is made
2026-12-22 | i5 | `assets/Source/iso/` is kept in git though the rest of `assets/Source/` is not: the master .blend holds the operator's own edits
2026-12-22 | i5 | Models are made and exported in Blender 5.2, not 5.3, so both of the operator's Blenders open the master
2026-12-22 | i5 | The painted bridge has no braces over the line: the plain one's cut through the train, and would hide a man on the deck
2026-12-22 | i5 | Painted pieces share one material, each point carrying its own colours: a piece is one draw, and no picture files are needed
2026-12-23 | i5 | The operator's 13 notes on playing France in iso (`docs/I5-PLAYTEST-NOTES.md`): all of Claude's recommendations approved, and the bridge's style
2026-12-23 | i5 | The iso board may be wider than the paper one, so it fills the window: the rule that both give the same shape is dropped, and the page moves when the view is switched
2026-12-23 | i5 | With one of the bridge's two charges gone off the train stops short of it and pays nothing; the whole bridge down within a turn of it still pays 5
2026-12-23 | i5 | Paper graphics laid over the 3D board are listed once, each to be kept, replaced or removed, for the operator to approve as a list: BOOM!, the exchange's flash and DESTROYED were one problem in three places
2026-12-23 | i5 | The iso board may be wider than paper's, to 1.92 to 1 (`widest`, camera.json); `boardAspect(map, room)` is asked twice, so the right page is the same beside either board. Replaces I1's "both boards give the same shape"
2026-12-23 | i5 | The iso sheet keeps the paper board's height in units and widens with the frame, so lettering stays its paper size while the hexes grow
2026-12-23 | i5 | The board switch is also a box on the contents page and the orders; on the contents it belongs to no mission, and iso is loaded when ticked, so a browser without WebGL says so there
2026-12-23 | i5 | The paper fibre is not laid over the iso board, and the ground is sharpened in the shader, not by a finer STEP: the fibre was most of the softness, and growing the land already takes about a second
2026-12-23 | i5 | Torchlight falls away from the man and eases inside the yellow line, with a floor on every seen hex: light must never lie
2026-12-23 | i5 | Water highlights gather in drifting patches: even glitter was distracting
2026-12-23 | i5 | The cut line's flicker borrows the blast's shadow lamp and a fixed list: no extra shadow lamp, no dice
2026-12-23 | i5 | No starburst or BOOM! on the lit iso board: its fire says it
2026-12-23 | i5 | A target whose line was only cut is stamped LINE CUT on both boards: it still stands
2026-12-23 | i5 | Middle-drag moves a zoomed board beside left-drag: the operator's request
2026-12-23 | i5 | A bridge damaged before the train reaches it halts the train and pays nothing; the whole bridge down on turns 9 to 11 still pays 5: the operator's, as it crossed a half-blown bridge unharmed
2026-12-23 | i5 | `damagedTurn` is kept on an objective when its first charge goes off: the train's place is worked out from the turn, so the turn must be known
2026-12-23 | i5 | The damaged bridge always breaks at its west pier, whichever charge went: one model, and the train comes from that side
2026-12-23 | i5 | Lit windows and lamps are split off by material into their own mesh, so they can go dark with the line
