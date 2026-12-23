# Burn by Dawn — Roadmap

For the operator's reference. SPEC.md stays the source of truth for how the game works;
this file says what comes next and in what order. STATE.md says where we are today.
Update it when a phase finishes or the plan changes.

Phases 1 to 5 are done and their history is in `ROADMAP-ARCHIVE.md` (moved 16 Oct 2026):
v1.0, the missions architecture, the airfield, the aqueduct, and teaching the game (the
text diet, the cues, the training course, the playtest kit). A file that cites "ROADMAP.md
Phase N" means the archive.

---

## Where we are

20 Dec 2026, build M62. Four missions (France, the airfield, the aqueduct, the heavy water
plant) and the training course, all playable from the contents page, at three difficulty
levels, with painted art and recorded sound (the heavy water plant's echo and wind still made
in code, ART-PROMPTS.md Priority 32). The operator places notes, labels and clear hexes, and
paints ground, in `?layout`. The test of the game is SPEC.md's two pillars: every success
makes the rest harder, and the player is hunter and hunted at once.

## Next, in order

1. **The isometric view** (the operator's decision, 20 Dec 2026): a second way to draw the
   board, a lit 3/4 diorama, chosen in the menu beside the paper board. Phases I0 to I7, below.
   It comes before everything else here.
2. **The M62 findings** (`docs/M62-FINDINGS.md`), the operator choosing. Claude's pick: the
   three stranger fixes first, then the gun.
3. **Gunnerside's five panel paintings** (ART-PROMPTS.md Priority 33), and its echo and wind
   recordings (32).
4. **Playtests on people who have never seen the game** (`docs/PLAYTEST.md`,
   `?playtest`) whenever a tester can be found, and a milestone of fixes for what they
   trip on, as M49b was. I3 is ready for one: `?skin=iso&playtest`.

## The isometric view, phase by phase

How it looks and what each overlay becomes is in `ART-ISO.md`. Each phase is a branch
(`i0-…`, `i1-…`) that ends at a gate the operator signs off, then merges to `main` behind the
switch, with the paper view unharmed. France goes all the way through first.

| Phase | What | Gate |
| --- | --- | --- |
| **I0** Spec and look-dev (**done**) | `ART-ISO.md`, the rules amended, stills of France at three hours of the night and a blast | The operator approves the stills and the spec |
| **I0b** Every map in plain form (**done**) | Every terrain and object on all five maps as a plain model, a scale sheet, the cinematic look, the land past the edge; stills only | The operator approves the proportions and the edge |
| **I1** Close the seams (**done**) | Everything outside `board.js` that assumes a flat SVG board (ten places, `ART-ISO.md`); the skin switch; a test that both boards keep the contract. No visible change | All tests pass; the bot's numbers byte-identical to M62's |
| **I2** Grey-box, playable (**done**) | Three.js vendored; camera; hex prisms; tokens; hover, click and select; move range, plan and pips, vision, routes, objectives, exfil | France plays start to finish in iso; switching mid-game works |
| **I3** Readability parity (**done**) | The rest of the view fields; tall ground fading; zoom; fits 1280x800. The quarter turn was dropped, silhouettes moved to I5 | A playtest where every risk reads as well as on paper |
| **I3b** France's quality pass, in stills (**done**) | France's light, ground, water and models raised again, after the proportions are approved; may come any time from I1 to I4 | The operator picks the frame I4 is judged against |
| **I4** Light (**done**) | The night's light from full moon to dawn; torchlight; the train's lamp; shimmering water; flashes; blasts, sparks and fires; the glow and the film finish | In-game frames match France at night in light and colour (leaves, grass and figures are I5's: the operator's, 22 Dec 2026) |
| **I5** The France kit (**done**) | Three parts, each signed off (`ART-ISO.md`): the land, grown in the game (**done**); what stands on it (**done**); the men (**done**). Bridge, six men, garrison, Dakota, train and chutes, from Blender; a man behind cover drawn through it as a silhouette | France plays fully dressed |
| **I6** Animation | Men and garrison walking and acting; the flyovers; the train and the boat | A recorded playthrough the operator is happy to show |
| **I7** Widen and polish | Desert, Italy and Norway kits; the course; speed on a mid-range laptop and over GitHub Pages; drifting cloud shadows; whether the right page is restyled | Every mission plays in both views; the new-map checklist is in SPEC |

**Assets** (from I5): one master `.blend` per theatre, set pieces named by objective id, one rig for our men and one for the garrison,
clips named as actions. An exporter writes `assets/iso/<theatre>/*.glb` and
`data/iso/kit.json`. Under about 15 MB a theatre. `.glb` is read by Three.js's
GLTFLoader, allowed from I5 (CLAUDE.md rule 1). The land is grown in the game, not exported.

**Blender is shared**: never through the Blender MCP unless the operator has said, in that
session, that Blender is free for this project. Headless, from a script, always.

---

## More missions after that (candidates, from the historical notes)

- **Bruneval** (France, 1942): drop onto the cliffs, take the radar parts, fight down to
  the beach and go out by sea. A *carry* objective rather than a demolition, and it
  could share the boat exfil with mission 3.
- **Gunnerside** (Norway, 1943): snow, a gorge to climb, a plant that has to be wrecked
  with no shot fired. The purest stealth mission, a counterweight to the airfield.
- **Jedburgh / OSS** (France, 1944): a small team blowing a rail line with the Maquis.
  A possible smaller, shorter mission.

## Parked (good ideas, not now)

- **Comic panels at story moments** (the operator's, 2026-09-30): painted panels in the
  Commando-comic style that pop up at key moments: the drop, Dutch killed, the first
  enemy seen, the last charge set, victory, failure. The operator paints them. Needs a
  design pass first: which moments, how a panel shows and is dismissed without slowing
  play, one set shared by all missions or some per mission, and the art spec. A phase of
  its own after the airfield is playable.
  **In the game since M52** (the operator's, after trying it): two moments, the landing
  and mission accomplished (ART-PLAY.md). What is still parked is the rest: more moments
  (Dutch killed, the first enemy seen, the last charge set, failure) and their paintings.
  **Gunnerside's spec (M56) designs the next step**: a short fixed list of panel
  triggers (first onto a terrain, the first shot, the primary destroyed, the outcome)
  and five moments for that mission, as M61 (MISSION-GUNNERSIDE.md, Comic panels).

- **Different teams for different missions**, such as Australians at Nadzab, New Guinea
  (the operator's wish, not yet). For now every mission uses the same six men, and every
  mission stands alone with no saved progress. Phase 2 should still name the roster file
  per mission in missions.json, so that a new team later is new data and portraits, not
  new code.

- **Tips as in-world briefings** (the operator's, 14 Oct 2026): deliver the play tips
  in the 80s comic-annual manner rather than as bare pen notes: a radio message, a
  sergeant's field orders, a caption box in a comic panel. Short, in character, now
  and then wry. **The named men give the tips that touch their own traits** (Fitch on
  setting a charge quickly, Vance on not being seen). Needs a design pass first: which
  tips, where each sits so it never covers the board, and whose voice says what. It
  shares its look with the comic panels above, so plan the two together.

- **An "Advice" button** (the operator's, 14 Oct 2026): small, for a player who is
  stuck: it suggests one sensible move. `src/hints.js` already works out the turn
  card's one hint from the state, and the balance bot already chooses moves; the
  button would ask one of them on demand and ring what it names on the board. To
  settle first: whether it names a man and a hex or only the thing to worry about,
  and whether asking costs anything (the score, a count on the back page).

- **The grey-box as a view of its own, the "Euro game" version** (the operator's, 22 Dec 2026, on
  seeing I2: "I really like this 'greybox' aesthetic!"): plain blocks and wooden-looking pieces,
  kept as a third choice beside PAPER and ISOMETRIC. Not planned yet. **What it asks of I4 and I5:**
  add the painted kit and the cinematic light beside the plain models and light, chosen in
  `kit.js`, and never overwrite them; then the third view costs little. **Since I4 it is `?light=plain`**: what is left is a button.

- **A better clipboard** (the operator's, 14 Oct 2026): the training record is drawn
  in code for now and is good enough; improve it later, in code or as a painting.

- **Hiding a body** (the operator's, 13 Oct 2026): a rule to try. A man beside or on a
  body spends a lot of AP, or two turns, to drag it under cover, where the garrison
  does not find it. It gives a kill a second decision (stay and hide it, or go). Try it
  **with** the aqueduct's dearer knife, not after: on its own it makes killing cheaper,
  which is the opposite of what that map needs. As data: a cost and a turn count in
  `rules.json`, off (null) everywhere until tried.

- (The training drop in England was Phase 5's last part: built as the training course.)
- A service record (medals per mission) or unlocks. This needs saved progress, which
  CLAUDE.md rule 9 forbids. Missions stay standalone for now (the operator's call).
- Minifying the JS. See below.
- Seeded variety within a mission (patrol start points, sentry facings) for replay.

## Standing answers

- **Minification: no, not now.** It needs a build step (hard rules 1–2). GitHub Pages
  already gzips the JS to about 195 KB, which is under 4% of what a first visit
  downloads, and minified code is much harder to debug on the live site. The real
  saving is in the images (M25). Look again only if the game is packaged for itch.io or
  Steam, and then as a separate release script that never touches the source.
- **Greyed-out maps: yes, built with Phase 2 on real mission data.** A mock menu now
  would be thrown away.
- **When to spec the expansions:** a one-page outline of each now (enough to shape
  Phase 2). The full spec for mission 2 after Phase 2 lands. Building after v1.0.
