# Burn by Dawn — state

The short version of where the project stands. Rewritten at the end of every session;
keep it under a page. SPEC.md says how the game works, ROADMAP.md says what comes after
and why, DECISIONS.md says why things are as they are. This file only says where we are.

Last updated: 22 Dec 2026: I2, the grey-box, begun on `i2-grey-box`; stopped for the operator to pick the camera's angle.

## Where we are

- **`main` is M62 plus I0, I0b, I3b and I1.** The game looks and plays as M62; the iso look so far is stills
  (`tools/lookdev/`). **France at night** (`Claude outputs/i3b_maps/france_after.jpg`) is the frame I4 is
  judged against.
- **I1** (merged): the game asks the board for everything through one list of
  calls (ART-ISO.md, The board contract), the ten seams closed, `?skin=iso` / `?skin=paper`, and a test
  that both boards keep the contract. The iso board is a stand-in that draws paper until I2. Nothing looks
  different: the page matched `main` exactly and the bot's output is byte-identical to M62's.

## Next

1. **The camera's angle** (the operator's to pick, stills in `Claude outputs/i2_camera/`; 55 degrees recommended),
   then the rest of I2 in this order: ground markings, the sheet's markers and lettering, the ISOMETRIC / PAPER
   switch (France only, WebGL missing means paper), the goods train as boxes, a full France game. Done on the
   branch: Three.js 0.170.0, the camera, ground, targets, counters and mouse. I2 is the grey-box playable iso board (Three.js vendored).
2. France's figures against the ground stay low (1.4 to 2.0:1), which only the counters carry: for I4/I5.
3. Known weak spots in the stills: the diagonal terrace walls' ends look like stairs; the aqueduct's west
   end's rising ground is hard to see against the crags.

## Open with the operator

0. **Guesses in I1**, kept unless changed: no ISOMETRIC in the menu until I2; a switch mid-game drops a
   hover's ring until the mouse moves.
1. **Guesses in the maps pass, kept unless changed:** the cutaway height (1.5-1.75 m); "the airfield's
   roads and wire" read as too white and too springy; tree lowering on every map; the aqueduct's sizes
   and mountains behind only.
2. **Accepted with I0b's go-ahead**, seen as built or later: torch yellow; one key (`Q`) to turn the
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
