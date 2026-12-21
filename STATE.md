# Burn by Dawn — state

The short version of where the project stands. Rewritten at the end of every session;
keep it under a page. SPEC.md says how the game works, ROADMAP.md says what comes after
and why, DECISIONS.md says why things are as they are. This file only says where we are.

Last updated: 21 Dec 2026 (evening): France's quality pass (I3b) under way, the stills' checks built on branch `i3b-france-pass`, not merged.

## Where we are

- **`main` is M62 plus I0 and I0b.** The game is unchanged since M62.
- **Branch `i3b-france-pass`** (stills only, `tools/lookdev/`): the operator's notes on I0b sorted and
  answered (DECISIONS.md, 21 Dec). Done so far: moon raised to the spec's 43° (it was 34°), shadows lighter
  and cooler, focus eased (f/0.1 to f/0.35) and glow tightened, objectives get the pieces' own light,
  water glassier with a softer shore line. Then the night moon dimmed and cooled (step 2, half size),
  the torch pools fixed at the cause (step 3), then the moon 20% dimmer and bluer again (kept, the
  operator's, airfield included), the board evenly lit and the land past it falling softly into the dark (step 6, accepted):
  `Claude outputs/france_i3b_step6.jpg`, `gunnerside_i3b_step6.jpg`, `airfield_i3b_step6.jpg`.

## Next

1. **Decide with the operator** how France's pieces should stand out at a glance. The checks
   (`--checks` on `tools/lookdev/build_maps.py`; readings in `Claude outputs/i3b_checks/`): 16 of 17
   pieces under 3:1, men 1.5 to 2.2, counters 1.0 to 1.7 (their olive face is the grass's colour); in the
   squint the men by the wood vanish. Brighter rims and more light on the men were tried and reverted:
   the dark figures only came closer to the ground. Proposed next: a light paper face on the counters, so
   each dark man stands on his own pale disc whatever the ground. Gunnerside: 22 hexes behind the plant's
   bottom rows more than half hidden (the maps pass).
2. Session two, the maps: Gunnerside's trees, and its bottom two rows of buildings lowered or cut low;
   the airfield's roads and wire; the aqueduct (fewer olives in rows, tall walled terraces, mountains
   past the edge, two tiers of arches, ground rising to the span's ends); the exchange's warm glow.
3. Then I1, close the seams: plan it first.

## Open with the operator

1. **Guess:** dropping I0's ink line and dots is what "realistic and cinematic" asked for.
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
