"""Adapter for the APK's native Whisper engine and Android audio decoder."""
from types import SimpleNamespace

ANDROID_WHISPER_MODEL = "small-q5_1"


class AndroidWhisperModel:
    def __init__(self, *args, **kwargs):
        from java import jclass
        self.bridge = jclass("com.retium.field.WhisperTranscriber")

    def transcribe(self, path, *, language=None, **kwargs):
        text, detected_language = self.bridge.transcribe(str(path), language or "auto")
        return [SimpleNamespace(text=str(text).strip())], SimpleNamespace(
            language=str(detected_language), language_probability=0.0)
