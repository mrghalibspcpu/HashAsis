"""HashAsis local server (FastAPI). Serves the web app + brain API.

Run:  python -m hashassis.server      or      hashassis serve
Then open http://127.0.0.1:8765
"""
from __future__ import annotations
from pathlib import Path
from .core.brain import Brain
from .core.config import CONFIG
from .memory import STORE

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
brain = Brain()

try:
    from fastapi import FastAPI
    from fastapi.responses import FileResponse, JSONResponse
    from fastapi.staticfiles import StaticFiles
    from pydantic import BaseModel

    app = FastAPI(title="HashAsis", version="1.0.0")

    class ChatIn(BaseModel):
        text: str

    @app.get("/api/health")
    def health():
        return {"ok": True, "name": "HashAsis", "version": "1.0.0"}

    @app.post("/api/chat")
    def chat(body: ChatIn):
        return brain.think(body.text)

    @app.get("/api/briefing")
    def briefing():
        from .tools.calendar_tool import briefing as b
        return {"text": b()}

    @app.get("/api/events")
    def events():
        return {"events": STORE.list_events()}

    @app.get("/api/notes")
    def notes():
        return {"notes": STORE.data.get("notes", [])}

    @app.get("/")
    def index():
        return FileResponse(WEB / "index.html")

    app.mount("/static", StaticFiles(directory=str(WEB)), name="static")

except Exception as exc:  # fastapi not installed yet
    app = None  # type: ignore
    _IMPORT_ERROR = exc

def main():
    CONFIG.ensure_dirs()
    if app is None:
        print("FastAPI not installed. Run: pip install -r requirements.txt")
        raise SystemExit(1)
    import uvicorn
    print(f"HashAsis listening on http://{CONFIG.host}:{CONFIG.port}")
    uvicorn.run(app, host=CONFIG.host, port=CONFIG.port)

if __name__ == "__main__":
    main()
