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
