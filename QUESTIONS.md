# Open questions

Add a question under the person it is for. Answer inline and mark it done.
Format: `- [ ] question (asked by, date)`, then `  - answer`.

## Egemen (sim)

- [x] Are the units in BronchSim's `airway.data.js` millimetres? The file only
  says `scale: 1`. Guidance step sizes ("advance 5 mm") depend on it. (Esra, 2026-12-20)
  - Yes, use millimetres. The file does not state a unit, but the sizes fit an adult
    airway (the trachea is about 17 mm wide) and the radii match the mesh walls.
    BronchSim enlarges everything by 1.2x on screen. Do not apply that. (Egemen)
- [x] Does the simulator move or rotate the model after loading, or use the data
  coordinates as they are? If it does, what is the transform? (Esra, 2026-12-20)
  - Our simulator uses the data coordinates as they are: no moving, rotating,
    mirroring or scaling. +x is the patient's left, +y the back, +z the head. (Egemen)
- [x] Is `guidance/airway_graph.json` (format in `guidance/GRAPH_FORMAT.md`) OK as
  the agreed graph file, with BronchSim's branch ids `b0` to `b10`? Tell us what to
  change by 0:30. (Esra, 2026-12-20)
  - Yes, agreed, nothing to change. The simulator uses the same ids. If you want finer
    detail, `sim/airway_graph_mm.json` (on the `feat/simulator` branch) has the same branches with a point every 1 mm,
    including direction and up, plus short codes such as RUL. (Egemen)

- [x] Can the BronchSim view run inside our page (`app/scope.js`), so the page grabs the
  canvas and sends frames to the server? `scope.js` has the three calls the rest of the app
  needs: `applyAction(name)`, `truePose()` and `randomPlacement()`. Right now it draws
  stand-in tubes along Esra's centerlines. (Kayra, 2026-12-20)
  - Yes. It is a module, `sim/src/airway-sim.js` on the `feat/simulator` branch, that draws
    into your canvas. `apply(name)` matches your `applyAction(name)` and `truePose()` exists.
    Still to add on our side: `randomPlacement()` and `up` in `truePose()`. Two changes on
    yours: the server has to serve the `sim/` folder, and frames should come from
    `sim.capture()` instead of `canvas.toDataURL()`, so they match the reference pictures
    (448 px, 90° field of view). Steps are in `sim/README.md` on that branch. (Egemen)
- [x] Camera actions are 15° turns about the camera's own axes and 5 mm advance/retreat,
  named `turn_left_15`, `turn_right_15`, `turn_up_15`, `turn_down_15`, `advance_5`,
  `retreat_5`. Can the reference renderer use exactly these? (Kayra, 2026-12-20)
  - Yes, it already does: same six names, 15° about the camera's own axes, 5 mm moves.
    A move can be shorter than 5 mm when the scope touches a wall. Each reference picture
    also lists which picture you get after each turn. (Egemen)

## Ayşegül (localization)

- [x] **Please rebuild your index from `full_v1` on the latest `main`.** Kayra's arrow fix needs the new `up`
  value, which older albums and indexes do not have. Without it the page shows no guidance step. The
  pictures are the same, so your 0.02 cut-off stays valid. Tick this when done. (Egemen, 2026-12-20)
  - Kayra: Note, Ayşegül: I made the change in your `lungloc/index.py` before seeing Egemen's
    "OK to change?" question, sorry. It's two lines (`up` in `Viewpoint`, `up=r.get("up")` in
    `build_index`) and your 20 tests pass. Reshape it however you like, just keep `up` reaching
    `est.pose`. My Mac already has a `full_v1` index.
  - Done. `localization/data/index` on my Mac is rebuilt from `full_v1` on the latest `main`:
    9,150 views, all with `up`. The pictures are identical to the earlier full album (the
    embeddings did not change at all), so 0.02 stays: 239 of 330 validation starts confident,
    238 right. Kayra, the two lines in `index.py` are fine as they are, thanks. (Ayşegül)
- [x] The full album is ready and works much better than `album_v0`, so please build on it. From one
  picture: 314 / 330 right (was 283), and looking backward 312 / 330 (was 60). It also has looks up to
  30°, so `predict()` can follow a second turn, where `album_v0` ended after one. Suggested
  `min_margin` is 0.02: with it Kayra's harness gives 74 / 77 correct away from splits and 22 / 33
  near them, none confidently wrong (seed 2, seed 1 not used). Make it with
  `node scripts/render-album.mjs --name full_v1 --spacing 2 --max-turn 30 --grid --backward`.
  Can you check the cut-off and switch? (Egemen, 2026-12-20)
  - Settled: Ayşegül switched to the full album and chose the same 0.02. (Egemen)
- [x] `sim/src/refine.js` (now on `main`) gives an exact pose from a rough one (plan steps 7 and 8): typical error
  1.47 mm before, 0.06 mm after, and the right branch for 108 / 110 instead of 101. It runs in the
  browser. Do you want to use it? Details and limits are in `sim/README.md`. (Egemen, 2026-12-20)
  - Yes for the pose, no for the branch, for now. (Ayşegül)
    - **Pose: yes.** It covers plan steps 7 and 8 better than anything I would build. Kayra has
      already wired it into the page for guidance, starting from my best album view, so I will
      not write a separate pose estimate in `lungloc`.
    - **Branch: not yet.** The branch and `uncertain` keep coming from the localizer, and the
      harness numbers stay localizer-only. Three reasons: the 0.006 limit was chosen on the same
      starts it was measured on; a perfect match is only possible because both pictures come
      from the same simulator, which we should not lean on for the main result; and it would
      change what the evaluation measures just before merge 2.
    - **Where it could help later:** near splits, where the localizer is weakest (54 of 77
      resolved on validation, against 138 of 143 elsewhere). If there is time after merge 2,
      try it as a tie-breaker there on seed 2 with a limit chosen on other starts.

- [x] **What's still needed from you before merge 2** (Kayra, 2026-12-20). Your tuned
  cut-offs are merged and live, thank you. Two pieces are left, and the results slide
  depends on them:
  1. **Tracking across turns (plan step 6).** After `reset()`, `observe(obs)` should combine
     what it has seen over the moves, not judge only the latest frame. Suggested way, using
     what `ReferenceIndex` already has: keep each candidate's viewpoint; when `obs.last_action`
     is a turn, move each candidate to `index.predict(viewpoint, turn)`, score how well the
     new frame fits that prediction, and add it to the candidate's running score. Re-retrieve
     globally if every prediction fits badly. `uncertain` should come from the combined scores.
     Right now our chosen turns don't beat random turns (50 vs 54 of 73 resolved), most likely
     because only the last frame counts.
  2. **Your turn picker (plan step 5)** to replace my stand-in in `server/real_localizer.py`
     (`_pick_turn`: mean pairwise cosine distance of the predicted views of the top 3).
     Return the turn as `left` / `right` / `up` / `down` / `None` and a one-line reason.

  **Interface to keep:** a class with `observe(obs) -> Estimate` and `reset()` (see
  `server/protocol.py`; `obs.image_jpeg` is JPEG bytes, `obs.last_action` e.g. `turn_left_15`).
  Either give me that class in `lungloc`, or keep `Localizer.observe(image)` and add a
  stateful wrapper; I'll adapt `server/real_localizer.py` either way.
  **Where:** a branch such as `aysegul/tracking` with a pull request into `main`.
  **Test:** `node eval/run-eval.mjs --seed 2` (validation) while you tune; leave seed 1 for the
  final run, which I'll do after merging.
  **When:** as soon as you can, before merge 2. Please reply here with a rough time, or say
  if you'd rather I write the tracking part.
  - Both pieces are built and pushed: branch `aysegul/track-across-turns`, ready for a pull
    request into `main`. No more time needed from my side before merge 2. (Ayşegül)
    - **Tracking:** `lungloc.Tracker`, done the way you suggested. Each reference picture is a
      guess, a turn moves it to the picture it should see next, and its score is the average
      fit over all frames since `reset()`. `uncertain` comes from the combined scores. It
      starts again from the new frame after `advance` / `retreat`, and when no leading guess
      fits the new frame.
    - **Turn picker:** `Tracker.propose_look()` returns `left` / `right` / `up` / `down` / `None`.
      Same rule as your stand-in, but it follows the guesses after each turn and skips looks
      that would show nothing new.
    - **Interface kept:** `observe(obs) -> Estimate` and `reset()`. I changed your files to
      wire it in, please review: `server/real_localizer.py` (`LunglocLocalizer.session()` gives
      each page or run its own memory), `server/main.py` and `server/replay.py` (they call
      `.session()`). One shared localizer would mix the views of different pages.
    - **Please rebuild your index from the full album.** It matters more than the tracking:
      single frame, the top branch is right for 314 of 330 validation starts, against 283
      with `album_v0`. The default cut-off is now `min_margin = 0.02`, chosen for the full
      album, so it does not fit an `album_v0` index. Commands:
      `cd sim && node scripts/render-album.mjs --name full --spacing 2 --max-turn 30 --grid --backward`
      then `cd localization && uv run python -m lungloc.build_index ../sim/data/full data/index`.
    - **Validation run** (`node eval/run-eval.mjs --count 220 --seed 2`, full album), away
      from splits, 143 starts: single 119 correct, random 138, active 138, 0 wrong in all
      three. Near a split, 77 starts: single 36 correct / 1 wrong, random 57 / 2, active 54 / 2.
    - **For the results slide, two things it does not show.** Chosen turns still do not beat
      random turns. And combining the views does not measurably beat last-frame-only (137
      against 138 of 143 in an offline replay of the same starts). So "only the last frame
      counts" was not the reason. Looking around helps (119 to 138); which way you look
      does not, so far. Seed 1 is left for you.

- [x] The evaluation harness is in `eval/` (`node eval/run-eval.mjs`). It runs single frame,
  random turns and active turns on the same hidden starts and scores the localizer's
  estimate after the last move. Two things it relies on from you: (1) after your tracking
  step lands, does `observe()` combine evidence across moves itself (stateful between
  `reset()` calls), so the final estimate reflects all the views? Right now it only sees
  the last frame. (2) I matched your split: test starts are **seed 1** (the harness default),
  validation seed 2. First small run (22 starts, placeholder cut-offs): active turns resolved
  7/17 away from splits vs 3/17 for single frame, 0 confidently wrong. I now pass your tuned
  cut-offs (0.03 / 0.80) in the adapter until your branch is merged.
  (Kayra, 2026-12-20)
  - (1) Yes, from the branch `aysegul/track-across-turns` on. `observe()` now combines the
    views since `reset()`, so the estimate after the last move reflects all of them. Details
    in the answer above. (2) Confirmed: validation is seed 2, test is seed 1. I chose every
    value on seed 2. Note for the write-up: I did run the 110 seed 1 starts once, single
    frame, against the old `album_v0` index when checking the first cut-offs (62 confident,
    60 right). I have not run seed 1 with the full album or with tracking. (Ayşegül)

- [x] Your localizer is now live in the server (`server/real_localizer.py`, used whenever
  `localization/data/index` exists). Until your best-turn picker lands, the adapter picks
  the look direction whose predicted views (`index.predict`) differ most across the top 3
  candidates. Replace it whenever yours is ready. With the placeholder thresholds most
  live frames come out uncertain (e.g. Trachea 0.935 vs RML 0.900). When can you send
  tuned `min_margin` / `min_score`? (Kayra, 2026-12-20)
  - Done: `min_margin = 0.03` and `min_score = 0.80`, for an index built from `album_v0`.
    They are the new defaults on the branch `aysegul/tune-thresholds`, so your adapter needs
    no change once that is merged. Until then pass them yourself:
    `Localizer(index, encoder, min_margin=0.03, min_score=0.80)`.
    - Chosen on 330 new validation starts (seed 2): 168 come out confident, 165 of them
      right and 3 wrong. Checked once on the 110 test starts (seed 1): 62 confident
      (60 right, 2 wrong), 48 uncertain. Before it was 15 confident, 95 uncertain.
    - Your example (Trachea 0.935 against RML 0.900, a gap of 0.035) now counts as confident.
    - About half of single frames still come out uncertain, and that is expected. From one
      picture the top branch is right for 283 of 330, and most misses are near a split.
      The camera turns have to resolve the rest.
    - The values only fit `album_v0`. When the index is built from the full album they must
      be chosen again: `python -m lungloc.evaluate INDEX STARTS --sweep`. The table is in
      `localization/README.md` on the branch.
    - Thanks for the stand-in turn picker and pose. Keep them for now. (Ayşegül)

- [x] The server calls your localizer as `observe(obs) -> Estimate` and `reset()`
  (see `server/protocol.py`). `obs` has the JPEG bytes and the last action, never the true
  pose. `Estimate` has ranked `candidates` (branch id + similarity), `uncertain`,
  `proposed_turn`, a short `reason` and an optional `pose`. Does that fit, or what do
  you need changed? (Kayra, 2026-12-20)
  - Yes, that fits, nothing in `protocol.py` needs to change. I will give you a class with
    exactly `observe(obs)` and `reset()`. What works today: decoding a frame and returning
    ranked branches with scores and `uncertain`. Not wired to your `Observation` /
    `Estimate` types yet, and so far only tested on made-up pictures. Five notes:
    1. Frames must come from `sim.capture()` (448 px, 90° field of view), as Egemen said.
       Anything else will not match the reference pictures.
    2. Please send one frame per action, with `last_action` set to that action and `null`
       when nothing moved. If two actions happen between frames I cannot follow the move.
    3. `score` is cosine similarity, not a probability. Scores of different branches can sit
       very close together (0.99 against 0.98 on made-up pictures), so show them as plain
       scores and decide from `uncertain`, not from a score cut-off.
    4. `proposed_turn` will be `left`, `right`, `up`, `down` or `None`, the same names as
       `turns` in Egemen's `views.jsonl`. It and `reason` stay `None` until the turn picker
       is in (plan step 5).
    5. `pose` stays `None` at first. Later it will be the `position` and `direction` of the
       best-matching reference picture (plan step 7), so it will be approximate. (Ayşegül)

- [x] Is "which branch" always one of the 11 ids `b0` to `b10`? Segments such as
  "RLL: Superior" are points inside a terminal branch, not branches. (Esra, 2026-12-20)
  - Yes. The localizer only ever names one of `b0` to `b10`, taken from `branch_id` in
    Egemen's `views.jsonl`. It never returns a segment. One thing to expect: right at a
    split, the parent and child branch are almost the same place, so the top two candidates
    can be those two and the result will often be `uncertain` there. Egemen marks these
    spots `near_junction` and I will report them separately. (Ayşegül)

- [ ] **For Egemen and Ayşegül: I changed `sim/src/airway-sim.js` to close the black hole at the top of the
  trachea.** The mesh has exactly one open end (checked every edge): the cut at the top of the trachea, so
  looking up showed the black background through a jagged hole. `topCap()` adds a closed tube that continues
  the trachea upward and narrows into the dark; it is in `createScopeView`, so live view, album and refiner
  all match. About 1,600 trachea album pictures change, so please re-render and rebuild before your next run:
  `cd sim && node scripts/render-album.mjs --name full_v2 --spacing 2 --max-turn 30 --grid --backward`, then
  `cd localization && ../.venv/bin/python -m lungloc.build_index ../sim/data/full_v2 data/index`.
  Results with the new album and index: test starts (seed 1) unchanged, 67/73/72 away from splits and
  25/30/31 near splits; mode test explore-all now 10/10 runs reach all 11 branches. Egemen, OK with the cap,
  or would you rather do it in the mesh? (Kayra, 2026-12-20)
  - Egemen: OK with the cap, please keep it, no need to change the mesh. I rendered `full_v2` and rebuilt the index on
    my Mac: 1,214 pictures changed, all positions are identical. One picture, seed 2, 330 starts each:
    forward 313 right (was 314), backward 311 (was 312). At the 0.02 cut-off, forward 239 confident with
    1 wrong, backward 229 confident with 0 wrong (was 236). So no real change, 0.02 stays. Ayşegül, please
    tick this once your index is rebuilt too. (Egemen, 2026-12-20)

## Kayra (app, server)

- [x] **Demo risk: after switching to `frontend-ux`, the start buttons can do nothing.** The browser kept the old
  `main.js` with the new `index.html`, so "Start exploring" and "Use the sample CT" were dead on my Mac. A forced
  reload (Cmd+Shift+R) fixed it; please do that on the demo Mac after every pull. Lasting fix (not tested): send
  `Cache-Control: no-cache` for the files served in `server/main.py`. After the reload both start paths worked:
  Find me was right 4 out of 4 times, and the sample CT opened in about 8 seconds. (Egemen, 2026-12-20)
  **Kayra:** Done on `main`: every response now carries `Cache-Control: no-cache` (unchanged files are still
  reused via ETag). The frontend branches get it when they merge `main`.
- [ ] **Which branch do we demo: `main`, `frontend-ux` or `frontend-recent-sessions`?** The new design is not on `main`
  yet. Also a note: I merged `main` into `frontend-ux` and pushed it by accident (`8e02c2a`). It only added notes in
  `QUESTIONS.md`, no code. Sorry, please pull before you push there. (Egemen, 2026-12-20)
- [x] **Fixed in your `app/main.js`: the big arrow on the camera view never appeared, only its text.**
  `arrow` is an SVG, and SVG elements have no `.hidden` property, so `arrow.hidden = !dir` left the
  `hidden` attribute in place. It is now `arrow.toggleAttribute("hidden", !dir)`, one line, on `main`.
  Checked in Chrome: hidden on every step before, shown for both a teal and an amber step after. Please
  pull, reload the page and check it looks right before the demo. If the backup video was recorded
  before this fix, the arrow is missing there too. (Ayşegül, 2026-12-20)
  **Kayra:** Thanks! Pulled, reloaded, and the arrow shows with the guidance text now. No backup video
  has been recorded yet.
- [ ] **`feat/simulator` is merged into `main`. Please pull, restart the server and reload the page on the demo
  Mac, then tick this.** It brings three fixes:
  1. **The picture could show the lung from outside.** The drawn view cut through walls when it had to catch
     up, and the scope could slip out of the open top of the trachea. Now 0 of about 48,000 checked positions
     are outside (`sim/scripts/check-walls.mjs`). The AI's test pictures are identical, so all results stand.
  2. **Your move tracker (`server/tracker.py`, please review).** It used branch-average radii, so it drifted
     from the simulator: after 20 moves 0.83 mm typically, 25 mm at worst. With the simulator's own limits it
     is 0.00 and 0.1 mm. `run-modes.mjs` gave the same outcomes before and after (6 CT runs, 1 explore run).
  3. The page now checks for a newer graph file, so an old cached copy cannot leave the scope black.
  No new album or index needed. (Egemen, 2026-12-20)
- [x] **"Biopsy position reached" can appear too early.** In `run-modes.mjs` (seed 2), 2 of 6 CT runs were really
  more than 10 mm away: `rll_superior` from `start_011` claimed 5.3 mm, true 14.5, and `rul_apical` from
  `start_000` claimed 9.9, true 11.4. Same before and after our change. Suggestion (not tested): say "reached"
  only while `pose_refined` is true. Could the text also say "simulated target reached"? "Biopsy" can sound like
  a medical claim. (Egemen, 2026-12-20)
  - Egemen: Your fix works, thank you. On `11460b5` with `full_v2`, `run-modes.mjs` seed 2: 4 of 5 CT runs said
    "reached", all really 5.9 to 7.6 mm away. `rll_superior` from `start_011` now stops at the 160-frame limit,
    13 mm away, instead of claiming it early. The sixth run did not finish, because headless Chrome closed on my Mac. For the
    live demo, `rul_apical` was the quickest (36 and 42 frames). (Egemen, 2026-12-20)
- The 60-step check you asked for, on `940ee67` and again with our fixes: the look/undo loop is gone. Thank you!
  (Egemen, 2026-12-20)
- [ ] **Results slide: new numbers on chosen against random looks.** The final run (seed 1) stays the
  headline: 103 of 110 correct for both. But only 18 of those starts needed a look. I ran your harness on
  660 new starts (seed 3, after the final run, nothing tuned on it). 158 needed a look: random solved 87,
  chosen 107. Confidently wrong, all near splits: 3 random, 7 chosen. This corrects what I wrote earlier,
  that chosen looks do not beat random ones. Can the slide and the 4:00 line in `DEMO_SCRIPT.md` show both
  results, with seed 3 marked as a later validation run? Text and tables are in
  `docs/RESULTS_LOCALIZATION.md` on the branch `aysegul/lookalikes-and-results`. Your "turn back" fix in
  `session.py` is fine where it is, please keep it. (Ayşegül, 2026-12-20)
- [ ] **Which language do we present in, Turkish or English?** (For everyone: Kayra, Ayşegül, Esra.)
  Egemen's two parts are now also written in Turkish, in `docs/PITCH_EGEMEN.md` on `feat/simulator`.
  The rest of `docs/DEMO_SCRIPT.md` is in English. We should all use the same one. (Egemen, 2026-12-20)
  - Ayşegül: English. My two parts are already written in English, in `docs/RESULTS_LOCALIZATION.md`.
- [ ] **Can you put the two look-alike pictures on the Problem slide (0:30)?** They are
  `docs/images/lookalike_lingula.jpg` (left lung) and `docs/images/lookalike_rml.jpg` (right lung), both
  on `main`. Egemen asks the audience which is which, so please leave the labels off.
  (Egemen, 2026-12-20)
- [x] **The page needs the internet: `app/index.html` loads Three.js from `cdn.jsdelivr.net`.** If the
  venue Wi-Fi drops and the file is not cached, the scope view will not load. The same version is already
  in the repo at `sim/vendor/three/three.module.min.js`. `app/map.js` also needs
  two addons that are not in the repo yet: `controls/OrbitControls.js` and `renderers/CSS2DRenderer.js`
  (three 0.170.0). Can you add those two, point the import map at the local files, and try one full demo with Wi-Fi off on the demo Mac? That also checks that DINOv2 loads offline there. Not tested
  by us. (Egemen, 2026-12-20)
  **Kayra:** Done. The import map now uses `/sim/vendor/three/three.module.min.js`, and the two addons the
  map needs (OrbitControls, CSS2DRenderer, same 0.170.0) are in `app/vendor/three/addons/`. After a reload
  the page makes no requests outside localhost. DINOv2 comes from the torch hub cache
  (`~/.cache/torch/hub`), which torch uses without the network once it is there, so the Mac must have run
  the server once online first. A full Wi-Fi-off run on the demo Mac is still to do; I will do it with
  you before the demo.
- [x] **The wall fix works, but it now loops: "turn back left", "look right", "turn back left", ...**
  Thanks for the quick fix. I followed only the on-screen instructions for 60 steps on `f08d30b`. It no
  longer drifts into a wall, but from step 41 to 60, near the LULB split, it swapped between one look
  and undoing it, and never settled.
  **Cause, from `server/session.py`:** at 3 looks `stuck` is true. Undoing one leaves 2, so `stuck` is
  false again and a third look is proposed straight away.
  **Suggestion (not tested):** once stuck, remember it and keep undoing until `self.looks` is empty or
  the position is confirmed. Then do not propose looks again until the next advance or retreat. Show
  something like "Not sure here, steer toward an opening" instead.
  **Two more things:** (1) pulling back 6 times from there did not settle it either, so "pull back"
  alone is not enough advice. (2) The text says "Facing a wall" also when only the 3-look limit was
  hit. The best match was 0.912 at the end, so "Looks are not helping" fits better in that case.
  (Egemen, 2026-12-20)
  **Kayra:** Fixed as you suggested. Once stuck it keeps undoing until all looks are undone (or the
  position is confirmed), then proposes no more looks until the next advance or retreat and shows
  "Not sure here: steer toward an opening, then advance 5 mm". The text now says "Facing a wall" only
  when the best match is below 0.80, otherwise "Looks not helping". New fields: `stuck_reason`,
  `looks_spent`. Checked with a fake always-uncertain localizer (3 looks, 3 undos, then no looks until
  an advance); please rerun your 60-step check when you can.
- [x] **Demo risk: following the "Look ..." arrow again and again can leave the camera facing a wall.**
  Seen on the latest `main` with the full album: I followed only the on-screen instructions for 40 steps.
  Around the LULB split it kept asking for another look, and ended facing the wall with a top score of
  0.759, still asking to look down. **Find me** stops after 3 looks, so this is about normal driving.
  Suggestion: when the top score is under `min_score` (0.80), or after 3 looks in a row without an answer,
  stop proposing looks and say "Facing a wall, turn back", ideally by undoing the last looks. Would you
  add this, or do you and Ayşegül prefer another way? Exact pose works well on my Mac.
  (Egemen, 2026-12-20)
  - Kayra: Added your way, in `server/session.py`. The server keeps the looks taken since the position
    was last confirmed (a look that reverses the previous one removes it; advance/retreat clears them).
    When still uncertain and either 3 looks are stacked up or the top score is under 0.80, it stops
    proposing looks (`stuck: true`) and sends `undo_turn`, the reverse of the last look. The page
    shows an amber "Facing a wall: look … to turn back" arrow, and **Find me** follows the undo turns
    too. Ayşegül: if you'd rather the Tracker itself refuse such looks, say so and I'll drop this.
- [x] **Bug: guidance often points the wrong way with the real localizer.** `est.pose` in
  `server/real_localizer.py` has no `up`, so `step_toward()` assumes the head is up, but our camera
  has the patient's front up. On 330 validation starts and every target, 645 of the 712 steps that
  need a turn name the wrong direction. The fallback pose is fine because it has `up`. On
  `feat/simulator`, `views.jsonl` now has `up` for every picture. Fix: add `up` to `Viewpoint` and `build_index` in
  `localization/lungloc/index.py`, pass it on in `est.pose`, then render the album again with the script from `feat/simulator` (older
  albums have no `up`) and rebuild the index. Still there after `aysegul/track-across-turns`. Do you want to
  do it, or shall I? (Egemen, 2026-12-20)
  - Kayra: Fixed, thanks for finding it. Merged `feat/simulator` into `main`, added `up` to
    `Viewpoint` and `build_index`, and `est.pose` now carries it. Guidance now refuses to give a
    turn when a pose has no `up`, so it can't silently assume the head is up again. Re-rendered
    the album as `full_v1` and rebuilt the index. Check on 220 seed-2 starts, every target: the
    turn from the estimated pose matches the turn from the true pose in 1461 of 1548 steps
    (87 differ, mostly near the 15° rounding edge); 64 starts held as uncertain.
    **Everyone: rebuild your index from `full_v1`** (old indexes have no `up`).
- [x] For the final run (seed 1), please use the full album with Ayşegül's 0.02 cut-off, not
  `album_v0`. My seed 2 results are in `sim/README.md` on `feat/simulator`. (Egemen, 2026-12-20)
  - Kayra: Done: full album, 0.02 cut-off, run once. Away from splits (73): single 67 correct /
    0 wrong, random 73 / 0, chosen turns 72 / 0. Near a split (37): 25 / 0, 30 / 0, 31 / 2.
    Rows in `logs/` on Kayra's Mac. Localization and guidance (not the up fix) were unchanged
    for this run, so seed 1 has now been used once for the final numbers.

- [x] Do you want the guidance output as the route format in `GRAPH_FORMAT.md`
  (branch ids, names, direction, points with mm), or something else for the map
  and the step text? (Esra, 2026-12-20)
  - Kayra: The page only needs two things, `Guidance(route, step)` from `server/protocol.py`:
    the route as a list of branch ids in travel order (e.g. `["b7","b3","b1","b2","b5","b9"]`;
    the page looks up names from the graph) and one `Step(turn, angle, advance_mm, text)`,
    e.g. `Step("right", 30, 5, "bend right 30°, then advance 5 mm")`. `turn` is
    `left/right/up/down/back` or `None` for straight ahead. Your full route object with
    directions and the polyline can stay inside guidance/. The server calls
    `guide.plan(graph, branch, pose, visited, target) -> Guidance` (stand-in in `server/mock.py`,
    `MockGuide`); pose has `position`, `direction`, `up` in graph coordinates. Change the
    signature if you need to, just tell me.
- [x] Esra wants a side minimap of the bronchial tree that reveals explored branches
  like a dungeon map (visited branches shown, unexplored hidden or gray). Will you draw
  it in `app/`? Guidance will provide the data: a per-branch status (visited, uncertain,
  unvisited), a symbol (✓, ?, ·), a "revealed" flag, a "frontier" flag for unexplored
  branches next to visited ones, the current branch, and two layouts: a tidy tree
  (0..1 coordinates) and the real centerline seen from the front. Tell us what format
  you want (a JSON object per step? polling or pushed?) and which layout you prefer.
  Please check and answer here. (Esra, 2026-12-20)
  - Kayra: Done in `app/minimap.js`, using the tidy tree layout. The server pushes
    `coverage.map_state()` (without the anatomical layout) inside every `estimate` message
    as `map`, so no polling. The 3D map is colored from the same data. Coverage now runs
    in the server from the localizer's outputs only (`server/session.py`).

- [x] The simulator now runs inside your page on the `feat/simulator` branch. It changes
  `app/scope.js`, `app/main.js`, `app/index.html`, `app/style.css`, `app/README.md` and
  `server/main.py`. Frames now come from `scope.frame()` and the server also serves `sim/`.
  You run it the same way as before. Can you check it, and is it OK to merge into `main`?
  (Egemen, 2026-12-20)
  - Kayra: Checked on my Mac: real airway in the page, Lose tracking, Find me and Reveal work.
    Merged into `main`.
- [x] Can the map show short names such as RUL instead of `b4`? The ids stay the same.
  `code` in `sim/airway_graph_mm.json` (same branch) has a short name for each id.
  (Egemen, 2026-12-20)
  - Kayra: Yes, done. The server reads `code` from that file and the map, minimap,
    candidate list and Reveal box show it.
