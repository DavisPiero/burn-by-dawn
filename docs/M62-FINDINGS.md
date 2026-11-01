# M62 findings: what the gap hunt left for the operator

Written 1 Nov 2026. Nothing here is built. These are the things that need the operator's
eye: design, wording and rules. The fixes that needed no decision are in DECISIONS.md
(m62). Delete this file once it has been worked through.

## 1. A rules question

**France's blast misses the east end of the bridge (10,6).** It is two hexes from both
charge points. A man or patrol there survives, standing on canal once the bridge has
gone, and can step off either way. Should he die, or be washed ashore? Reproduce with:
`node tools/soak.mjs 100 --mission=france --level=easy --run=west --strict --seed=40 --shrink`

Smaller, same kind: charges left on a blown bridge, or on the beach after boarding, still
count as available, so such a night runs on to dawn.

## 2. Where a stranger will stick (from the walk-through)

1. **The dots.** Spotting at three dots is taught only in the course. Suggest one line on
   turn 1's card.
2. **The timers.** France has none, the other missions have the tin. Suggest saying so in
   the orders.
3. **Gunnerside's West run.** Three men can start at 0 AP with only greyed keys and no
   reason given. Suggest saying why in the card's hint.

## 3. Balance (bots, about 300,000 games, measured on M61)

Careful and naive are bot styles. **Passes:** Hard bites everywhere; nothing is settled by
turn 3; killing everything never beats care.

1. **Aqueduct: nobody hunts you.** Careful men hit per 100 man-turns after the first bang:
   0.0 Normal, 0.1 Hard (France 7 and 31, Gunnerside 2 and 5). So care barely pays: careful
   beats naive by 2 to 6 points, against 8 to 39 elsewhere. It plays as a clock puzzle.
   Adding squads changed nothing (87.7 to 87.7). No number fixes it: it needs a design change.
2. **Airfield Normal: success costs nothing.** Careful sightings fall after the first bang
   (3.9 to 2.7); France's rise 1 to 20. Careful, tidy, hunter and greedy all win 98 to 100%.
   Two Bowser squads and one bomb store squad were too weak (win 99.5 to 99.5).
3. **Four of six traits barely register.** Removing Treetops moves wins ±0.3; Steady Hands
   within 1; Quick Work and Cool Head within 2. Cat's Eyes matters (France Hard -7.5,
   airfield Hard -9). A trial of Quick Work as +1 AP: aqueduct Hard 44 to 54, Gunnerside
   Hard 58 to 67, airfield Hard 69 to 74, France Hard 60 to 57.
4. **The gun is a trap.** Fighting is at or below careful in all eight mission and level
   cells, by 0.5 to 17 points. A kill costs two turns and 3 alert; the knife one turn and
   none. Trial, `alert.gunfire` 1 and `silenced` 0: France Hard 51 to 58, airfield Hard 66
   to 69, aqueduct Hard 35 to 36. One game traced.
5. **Ratings track the level, not the play.** Gunnerside careful wins: Easy 65% LIKE
   GHOSTS; Hard 88% HEARD FOR MILES and 0% the top. Trial `scoring.win` 7 on Hard: bands
   90/9/1/0 become 0/71/27/2, win rate unchanged. This goes against WINNING.md's "The
   score is the same sum at every level".

Also: packing is nearly compulsory on France Hard (60 to 81). The airfield's signals tent
is free points, taken 98 to 100% with no cost in wins. Airfield West stays the best run
(Hard 80 against 62 to 67).

**Low confidence, the bot may be at fault:** pencil lengths; Steady Hands and Cool Head (it
rarely fires); a dead leader or sapper changing nothing on France Hard (it never calls the
RAF); return fire helping on Gunnerside Hard. It never uses the stone, a pass, stabilise or
the boat signal, so those are unmeasured.

## 4. Words: current, then suggested (tags from docs/WORDING.md)

- **C26, C27, N294:** "A man who reaches it is out"; "before dawn" (false on the aqueduct)
  → a boat variant, "each boards it [B]"
- **C8:** "Cover is slow going: 2 AP a hex" → "Woods and hedges…"
- **A23:** "takes every charge you carry" (5 of 6 on Normal) → "nearly every"
- **J23:** "Dawn in 3 turns" → "The boat goes in 3 turns" (boat missions)
- **C87:** "CANNOT BE KILLED — The reserve squad" → the airfield's car also; aqueduct none
- **D34:** "bridge post… close by" (it is 9 hexes; North is 7) → cut
- **N43:** "1 or 2 hexes" → "1 to 3"
- **D5, C29:** "Dakota" in Norway (the art is a Halifax)
- **G21:** "radio" on Gunnerside → "flare pistol"
- **KEYBOARD:** B leaves out boarding. C9's "lists every key" leaves out Enter, the arrows,
  / and Cmd-Z.

**The game never explains:** pinned costs 1 AP; Suspicious patrols pause and sweep; the
reserve comes on at Alarmed and watches the exfil; the aqueduct's replacement reserve;
prints and line cuts are missing from the dial's list.

## 5. Legibility, at 1280 x 800

Speech bubbles 7 px, counter names 6 px. On the ochre: red and green notes 2.6:1, the drop
cue's blue 2:1. Told by colour alone: the danger wash, the dawn strip, the blue AP dots. The
wash's red against green is the risk for colour-blind players.

## 6. Size and caching

- First visit is 6.17 MB gzipped (was 6.55), of which the page waits for 4.12 MB, capped at
  8 s. The paper-fibre PNG as a JPEG would save 0.96 MB more, with a small code change.
- 58.1 MB of what is published is never loaded (`reference/`, PNG portraits, `_full`). It
  costs players nothing, only repository size.
- For up to 10 minutes after a push, GitHub Pages can serve old code against new data,
  including on a reload. Cmd+Shift+R avoids it. No clean fix exists without a build step;
  the error box now says to wait and reload.
