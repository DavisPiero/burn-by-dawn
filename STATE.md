# Burn by Dawn — state

The short version of where the project stands. Rewritten at the end of every session;
keep it under a page. SPEC.md says how the game works, ROADMAP.md says what comes after
and why, DECISIONS.md says why things are as they are. This file only says where we are.

Last updated: 21 Dec 2026: I0b, every map in the isometric look, signed off and merged.

## Where we are

- **`main` is M62 plus I0 and I0b, pushed.** The game is unchanged since M62. The margin says build M62.
- **The isometric view** (the operator's, 20 Dec 2026) is a second way to draw the board, a lit
  3/4 diorama, beside the paper one. Phases are in ROADMAP.md; the look is in `ART-ISO.md`.
- **Phase I0b is done** (signed off 21 Dec 2026). Stills only, nothing in `src/`: all 45
  terrains and 41 objects as plain models, all five maps with land running on past the edge, a
  first-light France and a scale sheet, in `docs/lookdev/maps/`. The look is now cinematic: no
  ink line, no printed dots. Its data is `data/iso/terrain-art.json`, with a test.
- **Four missions and the course, all playable.**

## Next

1. France's quality pass, in stills (I3b in ROADMAP.md): the moon on the water, ground, models; and the fixes in `ART-ISO.md`
   (The maps in stills) that fall to it.
2. I1, close the seams, on a new branch: no visible change, the bot's numbers identical to
   M62's. Plan it first and wait for the operator's go-ahead.
3. After the iso track: `docs/M62-FINDINGS.md`, Priority 33's paintings, a playtest.

## Open with the operator

1. **May I4 use Three.js's post-processing add-ons** for the glow and film finish? CLAUDE.md rule 1
   says ask. Recommended: yes.
2. **Guess:** dropping I0's ink line and dots is what "realistic and cinematic" asked for.
3. **Accepted with I0b's go-ahead**, seen as built or later: torch yellow; one key (`Q`) to turn the
   board; pieces larger than life; a plate under each man; PAPER the default.

**From before:**

0. **Guess in M62:** a click beside a comic panel only dismisses it, except on the back
   page. The blast at France's bridge end, and all else in `docs/M62-FINDINGS.md`, is theirs.
1. **Guesses in M61**, kept unless changed:
   - The captions for the bang (O63d) and failed (O63e) panels; failed is neutral on
     the hall, as a night can fail with it blown. One painting for failed and withdrawn.
   - A silenced kill counts as the first shot (as the back page counts it), so the
     "shot rang down the gorge" panel can follow a kill.
   - The tilt order is fixed (left, right, left, right), not random.
   - The contents masthead is a slimmer strip of the title card (8:1, was 5.8:1) to
     make room. **Please look.**
2. **Still standing from before** (the operator accepted M60's guesses on 25 Oct):
   France a little easier than its baselines say; the bugle for a lesson passed; the
   knife's cry worded "a cry"; the record's tab at the top centre; M59–M59d's map and
   bot guesses.

## Owed

- **From the operator:** Gunnerside's five moment panels (33); its echo and wind (32,
  music optional); optional art 21 (winter kit).
- **Parked in ROADMAP.md:** tips as in-world briefings, an Advice button, hiding a body,
  more panel moments for the other missions.
