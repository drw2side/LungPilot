"""LungPilot server: serves the page and runs the localize -> guide loop.

Run from the repo root:
    .venv/bin/python -m uvicorn server.main:app --reload --port 8000
then open http://localhost:8000
"""
from __future__ import annotations

import logging
import os
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.staticfiles import StaticFiles

from .graph import AirwayGraph
from .mock import MockLocalizer
from .nodules import build_nodules
from .real_localizer import LunglocLocalizer, index_available
from .session import Session

log = logging.getLogger("lungpilot")
ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"

app = FastAPI(title="LungPilot")


@app.middleware("http")
async def no_stale_pages(request, call_next):
    """Browsers must re-check page files after every pull, or an old main.js can meet a new
    index.html and the buttons do nothing (Egemen's report). no-cache still reuses unchanged files."""
    response = await call_next(request)
    response.headers.setdefault("Cache-Control", "no-cache")
    return response
graph = AirwayGraph()
nodules = build_nodules(graph)


def make_localizer():
    """DINOv2 localizer if its index is built, else the mock. LUNGPILOT_LOCALIZER=mock forces the mock."""
    if os.environ.get("LUNGPILOT_LOCALIZER") != "mock" and index_available():
        log.warning("localizer: lungloc (DINOv2)")
        return LunglocLocalizer()
    log.warning("localizer: MOCK (build localization/data/index for the real one)")
    return MockLocalizer(list(graph.branches))


localizer = make_localizer()  # model and index loaded once; each Session gets its own memory
LOCALIZER_NAME = "lungloc" if isinstance(localizer, LunglocLocalizer) else "mock"


def new_localizer():
    """A localizer with its own memory, for one page or one eval run."""
    return localizer.session() if LOCALIZER_NAME == "lungloc" else MockLocalizer(list(graph.branches))


@app.get("/health")
def health() -> dict:
    return {"ok": True, "localizer": LOCALIZER_NAME}


@app.get("/nodules")
def get_nodules() -> list:
    return nodules


@app.get("/graph")
def get_graph() -> dict:
    return graph.raw


# ---- evaluation: the harness (eval/run-eval.mjs) sends frames only, never the true pose ----
_eval_sessions: dict[str, Session] = {}


@app.post("/eval/step")
async def eval_step(body: dict) -> dict:
    run = str(body.get("run", "default"))
    if body.get("reset") or run not in _eval_sessions:
        if len(_eval_sessions) > 200:
            _eval_sessions.clear()
        _eval_sessions[run] = Session(graph, new_localizer())
        _eval_sessions[run].localizer.reset()
        nid = body.get("nodule")  # CT target mode for the mode harness (eval/run-modes.mjs)
        _eval_sessions[run].set_nodule(next((n for n in nodules if n["id"] == nid), None))
    if body.get("refined"):  # exact pose from refine.js, computed by the harness from frame + rough pose
        _eval_sessions[run].set_refined(int(body["refined"].get("seq", -1)), body["refined"].get("pose") or {})
    msg = {"seq": body.get("seq", 0), "image": body.get("image", ""), "last_action": body.get("last_action")}
    out = await run_in_threadpool(_eval_sessions[run].frame, msg)
    out.pop("map", None)
    return {**out, "localizer": LOCALIZER_NAME}


@app.websocket("/ws")
async def ws(socket: WebSocket) -> None:
    await socket.accept()
    s = Session(graph, new_localizer())
    try:
        while True:
            msg = await socket.receive_json()
            kind = msg.get("type")
            if kind == "frame":
                await socket.send_json(await run_in_threadpool(s.frame, msg))
            elif kind == "lost":
                await socket.send_json(s.lost())
            elif kind == "reveal":
                await socket.send_json(s.reveal())
            elif kind == "refined_pose":
                s.set_refined(int(msg.get("seq", -1)), msg.get("pose") or {})
            elif kind == "set_target":
                s.set_target(msg.get("branch"))
            elif kind == "set_mode":
                nid = msg.get("nodule")
                s.set_nodule(next((n for n in nodules if n["id"] == nid), None))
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
