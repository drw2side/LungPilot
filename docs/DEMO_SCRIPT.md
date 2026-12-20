# Demo and rehearsal script (Kayra)

Slides: [LungPilot pitch](https://claude.ai/artifact/GeYhPEdBFnd8LPNPsNqwh1) (private to Kayra until shared).
Target length: 5 minutes talk + live demo, then questions.

## Before the room (10 min ahead)

1. `cd ~/Documents/LungPilot && git pull`
2. Start the server: `.venv/bin/python -m uvicorn server.main:app --port 8000`
3. Open http://localhost:8000/health and check it says `"localizer":"lungloc"` (not `mock`).
4. Open http://localhost:8000, press W a few times, check the scope moves and the panel says "Connected to server".
5. Untick "Use simulator pose (fallback)" and "Record frames". Clear any target.
6. Have the backup video open in a second window.

## Running order

| Time | Slide | Who | Say |
| --- | --- | --- | --- |
| 0:00 | Cover | Kayra | The question: when two branches look alike, can the scope choose the view that tells them apart? |
| 0:30 | Problem | Egemen | Narrow view, look-alike openings, missed branches. A map only helps if you can place the camera on it. |
| 1:15 | Idea | Esra | Straight ahead A and B look the same; left tells nothing; right shows the opening. Look where the guesses disagree. |
| 2:00 | How it works | Ayşegül | Simulator → DINOv2 match → best turn → coverage → guidance. The AI never sees the true position. |
| 2:45 | Live demo | Kayra drives | See below. |
| 4:00 | Results | Ayşegül | Same 110 hidden starts. Turning helps; active turns don't beat random yet, and why. |
| 4:40 | Limits | Esra | Simulation-based training concept, not clinical. |
| 4:55 | Team | Egemen | Thank BronchSim authors by name. Questions. |

## Live demo (about 75 s)

1. Drive down the trachea with W: the map fills in teal ✓ as branches are confirmed.
2. Ask a judge to press **Lose tracking**. The scope jumps to a hidden spot; the banner says "Tracking lost".
3. Press **Find me: up to 3**. Point at the candidate list (scores are similarity, not probability), the amber arrow and the reason line.
4. Press **Reveal**. Read out correct / wrong / unresolved honestly.
5. If correct: show the blue route to the nearest missed branch and the teal step text. Click a branch on the map to show target mode.

## If something breaks

- Page says "Disconnected": restart the server (step 2), reload the page.
- Localizer misbehaves: tick **Use simulator pose (fallback)** and say so out loud. Guidance and coverage keep working.
- Anything else: play the backup video and keep talking.

## Questions to expect

- *Can the AI cheat?* No: it gets pixels and the last move only. The true pose goes to the scorer and the fallback switch.
- *Why not just more data?* One frame can't separate look-alike branches; the next view can.
- *Is this clinical?* No. One CT-derived airway, simulation only.
