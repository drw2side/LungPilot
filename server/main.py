"""LungPilot server: serves the page and runs the localize -> guide loop.

Run from the repo root:
    .venv/bin/python -m uvicorn server.main:app --reload --port 8000
then open http://localhost:8000
"""
from __future__ import annotations

import logging
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

from .graph import AirwayGraph
from .session import Session

log = logging.getLogger("lungpilot")
ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"

app = FastAPI(title="LungPilot")
graph = AirwayGraph()


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.get("/graph")
def get_graph() -> dict:
    return graph.raw


@app.websocket("/ws")
async def ws(socket: WebSocket) -> None:
    await socket.accept()
    s = Session(graph)
    try:
        while True:
            msg = await socket.receive_json()
            kind = msg.get("type")
            if kind == "frame":
                await socket.send_json(s.frame(msg))
            elif kind == "lost":
                await socket.send_json(s.lost())
            elif kind == "reveal":
                await socket.send_json(s.reveal())
            elif kind == "set_target":
                s.set_target(msg.get("branch"))
            elif kind == "set_fallback":
                s.fallback = bool(msg.get("on"))
            elif kind == "record":
                await socket.send_json(s.set_record(bool(msg.get("on"))))
            elif kind == "reset":
                s.reset()
            else:
                await socket.send_json({"type": "error", "error": f"unknown type {kind!r}"})
    except WebSocketDisconnect:
        log.info("client disconnected")
    finally:
        s.close()


app.mount("/sim", StaticFiles(directory=ROOT / "sim"), name="sim")  # must come before "/"
app.mount("/", StaticFiles(directory=APP_DIR, html=True), name="app")
