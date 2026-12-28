"""Text-to-speech. Android: native TTS (bridge). Browser: speechSynthesis. Server: optional."""
from __future__ import annotations

def available() -> bool:
    try:
        import pyttsx3  # noqa
        return True
    except Exception:
        return False

def speak(text: str) -> None:
    import pyttsx3
    engine = pyttsx3.init()
    engine.say(text)
    engine.runAndWait()
