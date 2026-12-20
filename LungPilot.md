# LungPilot | Build brief for a coding agent

Build a browser-based bronchoscopy training prototype. The user drives a virtual scope through a branching airway, loses tracking, and asks the AI to find its location again. The AI chooses where to look, uses the new view to distinguish similar branches, then suggests a route to a branch the user has missed.

**Core question:** When two airway branches look alike, can the agent choose a camera movement that reveals which branch it is in?

We have about five hours, several people, a GPU and no physical robot. Prioritize a live, repeatable demonstration on one known 3D airway. This is a proposed simulation experiment. No clinical performance, trained model or working implementation is assumed.

## Why we chose this problem

A trainee looking through a narrow camera view can lose orientation, revisit a familiar branch and overlook another. A map helps only if the system can place the camera on it. Our main idea is **active localization**. When a frame admits several possible locations, use the next camera movement to gather evidence.

For example, two branches may look identical straight ahead. Looking left might show a plain wall in both. Looking right might reveal a side opening in only one. The agent should look right, observe what actually appears, and update its estimate. It should be able to say “still uncertain.”

## What the user should see

- A large first-person scope view with manual controls and a **Lose tracking** button.
- A synchronized 3D airway map. Mark visited branches in teal, unexplored branches in gray, and candidate locations in amber. Use symbols or labels as well as color.
- A **Find me** control. Show the leading candidates, the proposed camera movement and why it separates them. Let the user advance one move at a time or run up to three moves.
- A **Reveal** control that compares the estimate with the simulator's true branch. Then highlight a route to the nearest unvisited branch if the estimate is reliable. Count visits by branch, not by the percentage of tissue inspected.

A judge should be able to choose a different starting point and run the experiment again. Avoid a scripted success sequence.

## What to build

### 1. Simulator and reference map

Start from [BronchSim](https://github.com/andreajonas/bronchsimulator) and inspect the [live simulator](https://bronchsimulator.com/). Its Three.js app includes a CT-derived airway mesh in `airway.model.js` and labeled centerlines in `airway.data.js`. Retain the CC BY 4.0 attribution, including Andrea Jonas, Henry Guo and Chris Le Castillo, and identify modifications.

Sample viewpoints along the centerlines at several camera orientations. Render clean RGB frames without labels, HUD or map overlays. Store a reference index keyed by viewpoint with its branch, orientation, image features and neighboring viewpoints. Keep the references separate from the test starts.

**Keep the test honest.** The reference map is known. The current test location is hidden. After the judge relocates the camera, clear the old location estimate and movement history. Give the localization module only camera images and subsequent relative commands. Never feed it the live camera transform, branch ID, file name, simulator state or a map cursor that reveals the answer. The simulator may use hidden state to render, score and reveal results.

### 2. Visual localization

Use frozen [DINOv2 ViT-S/14](https://github.com/facebookresearch/dinov2) to encode reference frames once. Normalize the embeddings and start with cosine similarity. Retrieve several plausible viewpoints across distinct branches. Keep viewpoint hypotheses internally so the agent can predict what each camera orientation would see.

Check whether ordinary single-frame retrieval separates branches before adding complexity. Display similarity scores as scores. If the best candidates remain close, show ambiguity rather than invented confidence percentages.

### 3. Predict the next view and choose a move

Start with small left, right, up and down camera rotations at a fixed position. Use the same command magnitudes and camera convention in the simulator and reference renderer.

For every candidate location, look up its predicted next embedding under each command. Choose the command whose predicted embeddings differ most across plausible branches. A simple score is mean pairwise cosine distance across the top candidates for that command. This is a practical approximation to information gain.

Execute the chosen command once. Encode the observed image, compare it with each predicted view, update the candidate scores and advance their orientations. If all predictions fit poorly, retrieve again globally. Stop after three observations or when the score margin clears a threshold selected on separate validation cases.

**Learned world model extension:** Train a small MLP on simulated pairs of current features and relative actions to predict the next features. Compare it against the lookup approach on held-out views. If it performs poorly, keep the lookup version and label it accurately. DINOv2 encodes images. Only the action-conditioned predictor learns dynamics.

### 4. Coverage and routing

Track confirmed visits separately from uncertain ones. Preserve the pre-reset visit history for routing, but keep it out of the localization input. Once localized, use the airway graph and shortest-path search to suggest an unvisited branch. When uncertain, keep the route hidden. The AI contribution is deciding where to look to resolve uncertainty.

## How to divide the work

| Workstream | Deliverable |
| --- | --- |
| Simulation | Load the mesh, implement controls, export clean frames, hide and reveal location. |
| ML and data | Build the reference index, encode images, retrieve candidates and test the optional predictor. |
| Planning | Rank camera turns, update hypotheses and route through the branch graph. |
| Interface and evaluation | Draw the map, display evidence, log repeatable trials and prepare the live demo. |

Agree on one observation interface before integrating. The simulator sends RGB and the last relative action. The agent returns ranked branch IDs, scores, a proposed turn and an uncertainty flag. Ground truth goes to a separate evaluator.

## How we will know it works

Use identical hidden starts for single-frame retrieval, random camera turns and active camera turns. Hold out entire routes or position ranges and exclude exact test frames from the reference index. Compare correct branch identification after three moves, unresolved cases and confidently wrong answers. Show counts and denominators, including failures. Report whether active turns actually help.

A successful prototype lets a judge move the scope, trigger tracking loss, inspect competing hypotheses, watch the AI choose a view and verify its answer. If time is tight, preserve that loop before adding new anatomies or training a larger model.

## Data and research for the next version

- [1000Lungs example geometry](https://huggingface.co/datasets/chrisvoncsefalvay/1000lungs/tree/main/metadata/cases/synairg-maisi-bronch-000000-seed321431144/geometry) supplies a mesh, centerline graph and branch metadata. Render RGB views locally. Try a few [additional cases](https://huggingface.co/datasets/chrisvoncsefalvay/1000lungs/tree/main/metadata/cases) to test transfer. Report separately if a new map is provided at inference.
- [BronchoPose](https://b2find.eudat.eu/dataset/bfc698b7-7534-5167-9980-62b688c2efe4) provides simulated images and camera poses derived from six CT anatomies. Useful for a later prediction benchmark.
- [BronchoTop](https://arxiv.org/abs/2609.28328) studies RGB-only branch localization. [Wu et al.](https://arxiv.org/abs/2603.07909) use predicted future views to resolve conflicting navigation choices. Our demo asks which view best distinguishes possible current locations.

Keep the scope explicit. This is a simulation-based training concept. It does not establish clinical safety, detect lesions or demonstrate navigation in real patients.
