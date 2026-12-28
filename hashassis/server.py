"""HashAsis local server (FastAPI) v1.0.2. Web app + brain + REAL connectors.

Run:  python -m hashassis.server      or      hashasis serve
Then open http://127.0.0.1:8765
Connector credentials live in data/connectors.json (gitignored, chmod 600),
saved from the Connectors tab. Endpoints never return full secrets.
"""
from __future__ import annotations
from pathlib import Path
from .core.brain import Brain
from .core.config import CONFIG
from .memory import STORE

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
brain = Brain()
VERSION = "1.3.0"

try:
    from fastapi import FastAPI, Query
    from fastapi.responses import FileResponse
    from fastapi.staticfiles import StaticFiles
    from pydantic import BaseModel

    app = FastAPI(title="HashAsis", version=VERSION)

    class ChatIn(BaseModel):
        text: str

    class ConnectorIn(BaseModel):
        kind: str
        fields: dict = {}

    class GmailSendIn(BaseModel):
        to: str = ""
        subject: str = ""
        body: str = ""

    class TelegramSendIn(BaseModel):
        text: str = ""
        chat_id: str = ""

    class WaCloudSendIn(BaseModel):
        to: str = ""
        text: str = ""

    @app.get("/api/health")
    def health():
        from .connectors import registry
        return {"ok": True, "name": "HashAsis", "version": VERSION,
                "connectors": sorted(registry.masked().keys())}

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

    # ------------------------------------------------ connectors API
    @app.get("/api/connectors")
    def connectors_list():
        from .connectors import registry
        return {"connectors": registry.masked()}

    @app.post("/api/connectors")
    def connectors_save(body: ConnectorIn):
        from .connectors import registry
        allowed = {"ai", "wa_cloud", "gmail", "telegram", "youtube", "wa_auto"}
        if body.kind not in allowed:
            return {"ok": False, "error": f"Unknown connector: {body.kind}"}
        registry.save(body.kind, body.fields or {})
        return {"ok": True, "connectors": registry.masked()}

    @app.delete("/api/connectors/{kind}")
    def connectors_remove(kind: str):
        from .connectors import registry
        registry.remove(kind)
        return {"ok": True, "connectors": registry.masked()}

    @app.post("/api/connectors/gmail/send")
    def gmail_send(body: GmailSendIn):
        from .connectors import registry
        from .connectors.gmail import send_email
        return send_email(registry.get("gmail", "email"),
                          registry.get("gmail", "apppw"),
                          body.to, body.subject, body.body)

    @app.get("/api/connectors/gmail/inbox")
    def gmail_inbox(limit: int = Query(6, ge=1, le=25)):
        from .connectors import registry
        from .connectors.gmail import list_inbox
        return list_inbox(registry.get("gmail", "email"),
                          registry.get("gmail", "apppw"), limit)

    @app.post("/api/connectors/telegram/send")
    def telegram_send(body: TelegramSendIn):
        from .connectors import registry
        from .connectors.telegram import send_message
        token = registry.get("telegram", "token")
        chat_id = body.chat_id or registry.get("telegram", "chatId")
        return send_message(token, chat_id, body.text)

    @app.post("/api/connectors/whatsapp-cloud/send")
    def whatsapp_cloud_send(body: WaCloudSendIn):
        from .connectors import registry
        from .connectors.whatsapp_cloud import send_text
        return send_text(registry.get("wa_cloud", "token"),
                         registry.get("wa_cloud", "phoneId"),
                         body.to, body.text)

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
    print(f"HashAsis v{VERSION} listening on http://{CONFIG.host}:{CONFIG.port}")
    uvicorn.run(app, host=CONFIG.host, port=CONFIG.port)

if __name__ == "__main__":
    main()
