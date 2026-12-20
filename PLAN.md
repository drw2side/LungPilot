# LungPilot work plan

Full plan, with the timeline and details: [LungPilot build plan](https://claude.ai/artifact/NbttgKkEWrDmQKysS4m7xK)

Everyone does the 0:00 kickoff and both merges together. Fixed checkpoints: graph file agreed by 0:30, first reference views by 1:00, first localization accuracy by 1:30. Kayra leads merge 1 (one full live loop) and merge 2 (freeze).

## Egemen, Simulator (`sim/`)

1. Get the BronchSim fork running locally, with a clean view: no labels or HUD.
2. Confirm unit scale and agree the airway graph file with Esra, by 0:30.
3. Render a first rough batch of reference views, by 1:00.
4. Free-flying controls, and send frames plus true pose live.
5. Render the full reference album.
6. Hidden random start, reset, and the eval start list.
7. Add backward-facing views to the album.
8. Stretch: renders for render-and-compare.
9. Run the evaluation with Kayra, then support rehearsal.

## Ayşegül, Localization (`localization/`)

1. Load DINOv2 on the Mac's GPU.
2. Encode screenshots from the live BronchSim site, build the matching table.
3. Switch to Egemen's album, measure accuracy, list look-alike branch pairs, by 1:30.
4. Add "certain or uncertain" status from match scores.
5. Best-turn picker for uncertain cases.
6. Tracking along the graph, and lost detection.
7. Pose estimate from nearest reference views.
8. Stretch: render-and-compare, or tune thresholds.
9. Write the localization results, rehearse the Find me explanation.

## Esra, Guidance (`guidance/`)

1. Parse the airway data into a branch graph.
2. Routing between any two branches.
3. Coverage tracking on a test path.
4. Detect openings in real frames.
5. Step commands like "bend right 15°, advance 5 mm" from a known pose.
6. Coverage mode and target mode end to end.
7. Match detected openings to branches, and hold guidance when the pose is unsure.
8. Tune command wording by driving it.
9. Run guidance trials, write results, rehearse.

## Kayra, Interface and integration (`app/`, `server/`)

1. Create and push the repo. Done.
2. Server with fake pose and guidance, page with the camera view.
3. Frame recorder and replayer.
4. Arrow and step text overlay, map from the graph file.
5. Lead merge 1: one full live loop.
6. Lose tracking, Find me and Reveal buttons.
7. Map colors and symbols, click a branch to set a target.
8. Fallback switch to simulator pose.
9. Trial log, then draft the pitch and results slide.
10. Lead merge 2 and freeze, run the evaluation, record the backup video, run two rehearsals.
