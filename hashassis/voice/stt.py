"""Speech-to-text. Android: SpeechRecognizer (via bridge). Server: faster-whisper if installed."""
from __future__ import annotations

def available() -> bool:
    try:
        import faster_whisper  # noqa
        return True
    except Exception:
        return False

def transcribe_file(path: str, model_size: str = "base") -> str:
    from faster_whisper import WhisperModel
    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(path)
    return " ".join(s.text.strip() for s in segments).strip()
