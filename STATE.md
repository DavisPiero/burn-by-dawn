# Burn by Dawn — state

The short version of where the project stands. Rewritten at the end of every session;
keep it under a page. SPEC.md says how the game works, ROADMAP.md says what comes after
and why, DECISIONS.md says why things are as they are. This file only says where we are.

Last updated: 20 Dec 2026: I0, the isometric view's spec, signed off and merged.

## Where we are

- **`main` is M62 plus I0, pushed.** The game is unchanged since M62. The margin says build M62.
- **The isometric view has begun** (the operator's, 20 Dec 2026): a second way to draw the
  board, a lit 3/4 diorama, beside the paper one. It comes before the M62 findings and the
  Gunnerside panels. Phases I0 to I7 are in ROADMAP.md; the look is in `ART-ISO.md`.
- **Phase I0 is done.** Documents and stills only, nothing in
  `src/`: `ART-ISO.md` with the parity table (103 view fields); CLAUDE.md rules 1 and 8
  amended; SPEC.md and ROADMAP.md to match; four look-dev stills of France in `docs/lookdev/`.
- **Four missions and the course, all playable.**

## Next

1. I1, close the seams, on a new branch: no visible change, the bot's numbers identical to
   M62's. Plan it first and wait for the operator's go-ahead.
2. After the iso track: `docs/M62-FINDINGS.md`, Priority 33's paintings, a playtest.

**The operator's notes on the iso look, 20 Dec 2026** (proposed as a step I0b before I1, waiting
on their go-ahead):

- Plain, shaded primitive models of **every terrain and object on all the maps** first, to check
  scale and proportion. Then raise France's quality: lighting, models, shaders.
- **Land beyond the map's edge**, so the board is not a game board floating in space; it fades,
  darkens or mists so the play area stays clear.

## Open with the operator

**Guesses in I0**, kept unless changed (the look itself is signed off):

- **Guess:** what the garrison sees is torch yellow on the iso board, not the paper board's red tint.
- **Guess:** glow round lamps and fire is drawn with sprites, not a Three.js add-on.
- The other guesses are marked **(proposed)** in `ART-ISO.md`: the overlay sheet, one key
  (`Q`) to turn the board, pieces larger than life, a plate under each man, PAPER the default.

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
