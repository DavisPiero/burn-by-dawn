# Burn by Dawn — state

The short version of where the project stands. Rewritten at the end of every session;
keep it under a page. SPEC.md says how the game works, ROADMAP.md says what comes after
and why, DECISIONS.md says why things are as they are. This file only says where we are.

Last updated: 20 Dec 2026: I0, the isometric view's spec, written and waiting on sign-off.

## Where we are

- **`main` is M62, pushed**, and the game is unchanged since. The margin says build M62.
- **The isometric view has begun** (the operator's, 20 Dec 2026): a second way to draw the
  board, a lit 3/4 diorama, beside the paper one. It comes before the M62 findings and the
  Gunnerside panels. Phases I0 to I7 are in ROADMAP.md; the look is in `ART-ISO.md`.
- **Branch `i0-spec` holds phase I0, not merged.** Documents and stills only, nothing in
  `src/`: `ART-ISO.md` with the parity table (103 view fields); CLAUDE.md rules 1 and 8
  amended; SPEC.md and ROADMAP.md to match; four look-dev stills of France in `docs/lookdev/`.
- **Four missions and the course, all playable.**

## Next

1. The operator looks at the new stills and signs off I0.
2. Then I1, close the seams: no visible change, the bot's numbers identical to M62's.
3. After the iso track: `docs/M62-FINDINGS.md`, Priority 33's paintings, a playtest.

## Open with the operator

**I0, the gate** (stills reworked three times to the operator's notes of 20 Dec; please look again):

- Settled: perspective, with orthographic as the fallback; quiet pastel land, simple models in flat steps
  of shade, an ink line; finely chamfered hexes; low water; a bright full moon; torchlight shows what the garrison sees; blasts, sparks and headlights light
  the board; water shimmers; cloud shadows are a later bonus; the UI and comic panels stay.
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
