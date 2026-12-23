# Burn by Dawn — state

The short version of where the project stands. Rewritten at the end of every session;
keep it under a page. SPEC.md says how the game works, ROADMAP.md says what comes after
and why, DECISIONS.md says why things are as they are. This file only says where we are.

Last updated: 23 Dec 2026: I5 part 2 is signed off and merged; part 3, the men, too. I5 is done; I6 is next.

## Where we are

- **`main` is M62 plus I0, I0b, I3b, I1, I2, I3, I4 and I5.** On paper the game looks and plays as M62; the finished iso look
  is still only stills (`tools/lookdev/`). **France at night** (`Claude outputs/i3b_maps/france_after.jpg`) is the frame I4 is
  judged against.
- **I1** (merged): the game asks the board for everything through one list of calls (ART-ISO.md, The board contract).
- **I2** (merged): France plays from the drop to the back page on a 3D board of plain
  blocks, at 50 degrees (the operator's pick). BOARD in the gear menu switches ISOMETRIC / PAPER at any time; the
  other missions stay on paper. Paper and the bot's numbers are unchanged from M62's.

- **I3** (merged): France's iso board now has the drop, flyover, blasts, shots, knife, stones, swims,
  orders' reach, the pen's notes and rings, search marks and red clock; trees and houses fade by the mouse, the path
  and the picked man; the wheel zooms, a drag moves it, `F` shows it whole. Paper draws as before and the bot's numbers are main's.
- **I4** (merged): the night runs from moonlight to a sunrise in the east; torches, windows, the train's lamp,
  shots, blasts and burning wrecks light the ground; the water moves and reflects; glow, grade and grain over it all. The plain
  look is `?light=plain`. Paper changes only in the last turn's log heading; the bot's numbers are main's. Before and after: `Claude outputs/i4_light/`.
- **I5 part 1, the land** (merged): France's ground rolls, with banks, worn roads, field patches, leafy
  trees, flowing hedges, grass and reeds, grown from the map.
  Paper (at the drop), `?light=plain` (after the landing) and the bot's numbers match main's. Before and after: `Claude outputs/i5_land/`.
- **I5 part 2, what stands on it** (merged): every piece for France is a Blender model, with wrecks. The iso board fills the window's width and is chosen from the cards; the train stops short of a damaged bridge.
- **I5 part 3, the men** (merged): figures with poses, plates with faces, rings and facing marks on the ground, shapes through cover,
  bodies. Paper and the plain look draw as main's did. Stills: `Claude outputs/i5_men/final_*.jpg`.

## Next

1. **I6, animation** (`ROADMAP.md`): plan it and wait for the go-ahead. Men still slide from hex to hex, and a man killed is just found lying. When a tester can be found, a stranger's playtest of France in iso: `?skin=iso&playtest`.
2. A man against bare ground is low in contrast (1.3 to 2.2:1); against the pale disc he stands on, 2.7 to 4.5:1.
3. Known weak spots in the stills: the diagonal terrace walls' ends look like stairs; the aqueduct's west
   end's rising ground is hard to see against the crags.

## Open with the operator

0. **Guesses in I5 part 3:** men 1.75 times life size, uniforms brighter than the land, a pale disc under each; a man still looks where he last
   walked; hidden shows before wounded; the move outline fades round heads; a patrol's body is two men; the first move's hint a flat pale figure;
   gunfire's light a third as strong; his role told by his figure, not his plate. **Not seen in it:** a night played to its end, a slower machine.
0. **Guesses in I5 part 2, its finish**, kept unless changed: where the three cards stand and their size (7 m by 2.15); sparks finer and more orange than
   first drawn; all three of the exchange's lines part at one cut, as on paper; the score reads "Telephone Exchange: line cut".
0. **Guesses in I5 part 2:** the west pier is the one that breaks; a set charge shows a satchel; the board no wider than 1.92 to 1;
   the words by the switch's boxes; the orders' buttons set closer; all the light's numbers.
0. **Guesses in I5 part 2, the bridge:** no braces over the line; planks either side of the rails; a pier down to its stump and a
   length of truss in the canal when it is blown; steel warmed against the blue moon.
0. **Guesses in I5 part 1:** roads and stones warmed so the moon does not turn them mauve; a low lip of ground where the marsh
   meets the canal; the painted land's railway runs farther past the edge; DAWN set smaller in the turn heading.
0. **Not known in I5 part 1:** its speed on a slower machine. Here a frame's median was about 19 ms against I4's 13, in noisy timings.
   Not seen in it: a mission played to its end, the train moving, a blast by a hedge.
0. **Guesses in I4**, kept unless changed: about 30 pictures a second; the hour moves over a second and a half; a hex several
   men see is lit by the brightest torch only; torches stay strong at dawn; BOOM! smaller and above the fire; no soot where a wreck
   burns; a halo on the canal's name and a paper edge on a dropped charge.
0. **Not known in I4:** how it runs on a slower machine (tried on this Mac only; the fallback has never been set off).

0. **Guesses in I3**, kept unless changed: zoom stops at 2.5 times; the board goes whole by itself when the turn
   passes; the Dakota flies at 9 m, a model's height, not a true one; faded trees keep about a fifth of their strength;
   paper round the pen's rings; the fuel dump's note moved under its ring.
0. **Guesses in I2**, kept unless changed: the button is called BOARD; ground colours about twice as strong as
   paper's; the picked man drawn over the others; counters 86% size on the back row; land past the edge darker; a
   switch mid-game drops a hover's ring until the mouse moves; the build number still M62.
1. **Guesses in the maps pass, kept unless changed:** the cutaway height (1.5-1.75 m); "the airfield's
   roads and wire" read as too white and too springy; tree lowering on every map; the aqueduct's sizes
   and mountains behind only.
2. **Accepted with I0b's go-ahead**, seen as built or later: torch yellow; pieces larger than life; a plate under each man; PAPER the default.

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
- **Parked in ROADMAP.md:** the grey-box as its own "Euro game" view, tips as in-world briefings, an Advice button, hiding a body,
  more panel moments for the other missions.
