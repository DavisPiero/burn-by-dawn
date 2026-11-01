# Burn by Dawn — state

The short version of where the project stands. Rewritten at the end of every session;
keep it under a page. SPEC.md says how the game works, ROADMAP.md says what comes after
and why, DECISIONS.md says why things are as they are. This file only says where we are.

Last updated: 1 Nov 2026: M62 built on `m62-gap-hunt`, waiting on sign-off. `main` is still M61.

## Where we are

- **`m62-gap-hunt` is M62, not merged, not pushed.** The margin says build M62. Tests: 318
  headless, 302 in `tests.html`. The bot's numbers are byte-identical to M61's.
- **M62 is a gap hunt**, fixes only: no rule, balance or look changed.
  - Bugs fixed: a lesson's drop playing on over a reset board; the timer tin surviving
    RESTART; passed lessons vanishing; End turn pressable behind a panel; Enter re-pressing
    the last button; charges dropped on the exfil; the seed link losing the mission.
  - Five false lines corrected, and six clipped texts fitted.
  - The game carries on if help, layout or the build line fail to load; slow connections
    no longer get a false error box; sounds load after the pictures.
  - New guards: `tools/soak.mjs` (random games), `tests/claims.test.js` (words against
    data), `tests/assets.test.js` (every path against git, case exact).
- **Four missions and the course, all playable.**

## Next

1. The operator reads `docs/M62-FINDINGS.md` and signs off M62 or not.
2. Choose from it. Claude's pick: the three stranger fixes first, then the gun.
3. Then as before: Priority 33's paintings, a playtest (`docs/PLAYTEST.md`), echo and wind.

## Open with the operator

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
