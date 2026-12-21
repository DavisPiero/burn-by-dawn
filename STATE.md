# Burn by Dawn — state

The short version of where the project stands. Rewritten at the end of every session;
keep it under a page. SPEC.md says how the game works, ROADMAP.md says what comes after
and why, DECISIONS.md says why things are as they are. This file only says where we are.

Last updated: 21 Dec 2026: France's quality pass (I3b) begun on branch `i3b-france-pass`, not merged.

## Where we are

- **`main` is M62 plus I0 and I0b.** The game is unchanged since M62.
- **Branch `i3b-france-pass`** (stills only, `tools/lookdev/`): the operator's notes on I0b sorted and
  answered (DECISIONS.md, 21 Dec). Done so far: moon raised to the spec's 43° (it was 34°), shadows lighter
  and cooler, focus eased (f/0.1 to f/0.35) and glow tightened, objectives get the pieces' own light,
  water glassier with a softer shore line. Half-size France: `Claude outputs/france_i3b_step1.jpg`.

## Next

1. **Torch pools still do not read.** Strength and colour changes in `look.py` barely moved them:
   trace the `land_torch` mask in the land shader and in `land.torches` before tuning again.
2. Rest of session one: the squint copy, the contrast number per piece and the hidden-hex check
   (fixes to the cause of three repeated notes); then France and Gunnerside at full size.
3. Session two, the maps: Gunnerside's trees, and its bottom two rows of buildings lowered or cut low;
   the airfield's roads and wire; the aqueduct (fewer olives in rows, tall walled terraces, mountains
   past the edge, two tiers of arches, ground rising to the span's ends); the exchange's warm glow.
4. Then I1, close the seams: plan it first.

## Open with the operator

1. **Look at** `Claude outputs/france_i3b_step1.jpg`: are the shorter, lighter shadows and the
   reflective water right? It is no darker than before, so night may now read too bright.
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
