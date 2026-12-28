import sys; sys.path.insert(0, ".")
from hashassis.core.brain import Brain
from hashassis.tools.calculator import calculate

b = Brain()

def test_calc():
    assert calculate("calculate 25 times 4")[0] == 100
    assert calculate("what is 1200 divided by 3")[0] == 400
    assert calculate("20 percent of 500")[0] == 100
    assert calculate("fifteen plus twenty")[0] == 35

def test_intents():
    r = b.think("calculate 45 times 12")
    assert r["intent"] == "calculator" and "540" in r["text"]
    r = b.think("play lo-fi music on youtube")
    assert r["action"]["type"] == "youtube_search"
    r = b.think("whatsapp Ahmed saying I am on my way")
    assert r["action"]["type"] == "whatsapp" and "ahmed" in str(r["action"]).lower()
    r = b.think("set a timer for 10 minutes")
    assert r["action"]["type"] == "timer" and r["action"]["seconds"] == 600
    r = b.think("add meeting tomorrow at 3 pm")
    assert r["intent"] in ("calendar_add", "reminder")
    r = b.think("briefing")
    assert "sir" in r["text"].lower()
    r = b.think("hello hashassis")
    assert r["text"]
    r = b.think("email ali@example.com saying hello there")
    assert r["action"]["type"] == "gmail_compose"

def test_roman_urdu_and_torch():
    r = b.think("kya time hai")
    assert "it is" in r["text"].lower()
    r = b.think("torch jalao")
    assert r["action"]["type"] == "torch" and r["action"]["on"] is True
    r = b.think("torch bujhao")
    assert r["action"]["type"] == "torch" and r["action"]["on"] is False

def test_telegram_connector_route():
    r = b.think("telegram par ye bhejo: salam dost")
    # either sent (if configured in dev env) or setup guidance — never crashes
    assert r["action"]["type"] in ("telegram", "telegram_setup")

def test_registry_masks_secrets(tmp_path, monkeypatch):
    monkeypatch.setenv("HASHASIS_CONNECTORS_FILE", str(tmp_path / "c.json"))
    from hashassis.connectors import registry
    registry.save("gmail", {"email": "me@gmail.com", "apppw": "abcd efgh ijkl mnop"})
    assert registry.configured("gmail", "email", "apppw")
    m = registry.masked()["gmail"]["fields"]
    assert "mnop" in m["apppw"] and "abcd" not in m["apppw"]
    from hashassis.connectors.gmail import send_email
    res = send_email("", "", "a@b.com", "s", "b")
    assert res["ok"] is False and res.get("dryrun") is True

def test_agent_intents_110():
    r = b.think("screen parho")
    assert r["action"]["type"] == "screen_read"
    r = b.think("mere WhatsApp messages parho")
    assert r["action"]["type"] == "read_whatsapp"
    r = b.think("video ko like karo")
    assert r["action"]["type"] == "yt_like"
    r = b.think("comments parho")
    assert r["action"]["type"] == "yt_comments"
    r = b.think("comment karo: nice video")
    assert r["action"]["type"] == "yt_comment" and r["action"].get("sensitive")
    r = b.think("back jao")
    assert r["action"] == {"type": "global_action", "action": "back"}
    r = b.think("open TikTok")
    assert r["action"]["type"] == "open_named_app"
    r = b.think("weather in Lahore")
    assert r["intent"] == "weather" and r["text"]  # live fetch or graceful message
    r = b.think("convert 100 USD to PKR")
    assert r["intent"] == "currency" and r["text"]

def test_knowledge_pack_120():
    r = b.think("japan ki currency kya hai")
    assert "yen" in r["text"].lower()
    r = b.think("pakistan kab bana aur founder kon hai")
    assert "1947" in r["text"] and "jinnah" in r["text"].lower()
    r = b.think("average of 10, 20, 30")
    assert "20" in r["text"] and r["intent"] == "average"
    r = b.think("simple interest 50000 par 5 percent 3 saal")
    assert "7500" in r["text"]
    r = b.think("meaning of success")
    assert "kamyabi" in r["text"].lower()
    r = b.think("ek nazm likho dosti par")
    assert r["intent"] == "poem" and "dosti" in r["text"].lower()
    r = b.think("islam ke 5 rukn batao")
    assert "kalima" in r["text"].lower()
