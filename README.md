# LungPilot

A browser-based bronchoscopy training prototype. The user drives a virtual scope through a branching airway, loses tracking, and asks the AI to find its location again. The AI chooses where to look, uses the new view to tell similar branches apart, then suggests a route to a branch the user has missed.

**Core question:** when two airway branches look alike, can the agent choose a camera movement that reveals which branch it is in?

This is a simulation-based training concept. It does not establish clinical safety, detect lesions or demonstrate navigation in real patients. See [LungPilot.md](LungPilot.md) for the full build brief and [PLAN.md](PLAN.md) for who does what, in order.

## Repository layout

| Folder | Workstream | Owner |
| --- | --- | --- |
| `sim/` | Simulator and reference map (BronchSim-based) | Egemen |
| `localization/` | DINOv2 reference index and candidate retrieval | Ayşegül |
| `guidance/` | Active camera-turn selection and routing | Esra |
| `app/` | Browser interface | Kayra |
| `server/` | Integration and observation interface | Kayra |

## Observation interface

The simulator sends an RGB frame and the last relative action. The agent returns ranked branch IDs, scores, a proposed turn and an uncertainty flag. Ground truth goes only to a separate evaluator, never to the localization module.

## Attribution

The simulator builds on [BronchSim](https://github.com/andreajonas/bronchsimulator) ([live simulator](https://bronchsimulator.com/)) by **Andrea Jonas, Henry Guo and Chris Le Castillo**, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Any BronchSim files in this repository are modified from the original; changes will be noted in `sim/`.
