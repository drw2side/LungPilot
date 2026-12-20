"""LungPilot server: serves the page and runs the localize -> guide loop.

Run from the repo root:
    python -m uvicorn server.main:app --reload --port 8000
then open http://localhost:8000
"""
from __future__ import annotations

import base64
import logging
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

from .mock import Evaluator, MockGuide, MockLocalizer
from .protocol import Observation, estimate_message

log = logging.getLogger("lungpilot")
APP_DIR = Path(__file__).resolve().parent.parent / "app"

app = FastAPI(title="LungPilot")


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.websocket("/ws")
async def ws(socket: WebSocket) -> None:
    await socket.accept()
    localizer, guide, evaluator = MockLocalizer(), MockGuide(), Evaluator()
    try:
        while True:
            msg = await socket.receive_json()
            kind = msg.get("type")
            if kind == "reset":
                localizer.reset()
                await socket.send_json({"type": "reset_ok"})
                continue
            if kind != "frame":
                await socket.send_json({"type": "error", "error": f"unknown type {kind!r}"})
                continue
            image = msg.get("image", "")
            if "," in image[:64]:  # strip a data-URL prefix if present
                image = image.split(",", 1)[1]
            obs = Observation(seq=int(msg.get("seq", 0)),
                              image_jpeg=base64.b64decode(image) if image else b"",
                              last_action=msg.get("last_action"))
            est = localizer.observe(obs)                         # sees image + action only
            evaluator.record(obs.seq, est, msg.get("true_pose"))  # truth goes here only
            await socket.send_json(estimate_message(obs.seq, est, guide.next_step(est)))
    except WebSocketDisconnect:
        log.info("client disconnected after %d frames", len(evaluator.records))


app.mount("/", StaticFiles(directory=APP_DIR, html=True), name="app")
