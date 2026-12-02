from types import SimpleNamespace

import pytest

from retium.transcription import LocalTranscriber, TranscriptionError


def test_faster_whisper_decodes_audio_with_installed_pyav():
    import io
    import wave

    audio = pytest.importorskip("faster_whisper.audio")
    wav = io.BytesIO()
    with wave.open(wav, "wb") as output:
        output.setparams((1, 2, 8000, 0, "NONE", "not compressed"))
        output.writeframes(b"\x00\x01" * 800)
    wav.seek(0)
    assert audio.decode_audio(wav, sampling_rate=16000).shape == (1600,)


class FakeSegment:
    def __init__(self, text: str):
        self.text = text


class FakeModel:
    def __init__(self):
        self.calls = 0

    def transcribe(self, path, **kwargs):
        del path, kwargs
        self.calls += 1
        return [FakeSegment(" Unit moving."), FakeSegment(" Hold position. ")], SimpleNamespace(
            language="en", language_probability=0.94
        )


def test_local_transcription_is_cached_by_clip_and_audio_hash(tmp_path):
    model = FakeModel()
    transcriber = LocalTranscriber(
        tmp_path / "transcripts",
        model_name="test",
        language="en",
        model_factory=lambda *args, **kwargs: model,
    )
    clip_id = "00112233-4455-6677-8899-aabbccddeeff"

    first = transcriber.transcribe(clip_id, b"encoded voice", "audio/webm")
    second = transcriber.transcribe(clip_id, b"encoded voice", "audio/webm")

    assert first["text"] == "Unit moving. Hold position."
    assert first["status"] == "ready"
    assert first["requested_language"] == "en"
    assert second == first
    assert model.calls == 1
    assert transcriber.status(clip_id)["language"] == "en"
    transcriber.close()


def test_local_transcription_rejects_invalid_clip_ids(tmp_path):
    transcriber = LocalTranscriber(tmp_path / "transcripts", model_name="test")

    with pytest.raises(TranscriptionError, match="clip id"):
        transcriber.transcribe("../escape", b"voice", "audio/webm")

    transcriber.close()


def test_android_transcription_detects_language_and_replaces_base_model_cache(tmp_path, monkeypatch):
    import sys

    request_languages = []

    def native_transcript(path, language):
        request_languages.append(language)
        return ["Verzamel bij de ingang.", "nl"]

    monkeypatch.setenv("RETICOM_ANDROID", "1")
    monkeypatch.delenv("RETIUM_TRANSCRIPTION_LANGUAGE", raising=False)
    monkeypatch.setitem(sys.modules, "java", SimpleNamespace(jclass=lambda _: SimpleNamespace(transcribe=native_transcript)))
    clip = "00112233-4455-6677-8899-aabbccddeeff"
    previous = LocalTranscriber(tmp_path, model_name="base", language="en", model_factory=lambda *a, **k: FakeModel())
    previous.transcribe(clip, b"audio", "audio/webm")
    previous.close()

    transcriber = LocalTranscriber(tmp_path)
    try:
        assert transcriber.cached(clip) is None
        result = transcriber.transcribe(clip, b"audio", "audio/webm")
        assert result["text"] == "Verzamel bij de ingang."
        assert result["language"] == "nl"
        assert result["model"] == "small-q5_1"
        assert request_languages == ["auto"]
    finally:
        transcriber.close()


def test_local_transcription_cache_can_be_deleted(tmp_path):
    model = FakeModel()
    transcriber = LocalTranscriber(
        tmp_path / "transcripts",
        model_name="test",
        language="en",
        model_factory=lambda *args, **kwargs: model,
    )
    clip_id = "00112233-4455-6677-8899-aabbccddeeff"
    transcriber.transcribe(clip_id, b"encoded voice", "audio/webm")

    assert transcriber.delete(clip_id) is True
    assert transcriber.cached(clip_id) is None
    assert transcriber.status(clip_id)["status"] == "unavailable"
    assert transcriber.schedule(clip_id, b"encoded voice", "audio/webm") is False
    transcriber.close()


def test_background_failure_is_visible_and_can_be_retried(tmp_path):
    import time
    model = FakeModel()
    attempts = []
    def factory(*args, **kwargs):
        attempts.append(1)
        if len(attempts) == 1:
            raise RuntimeError("engine missing")
        return model
    transcriber = LocalTranscriber(tmp_path, model_factory=factory)
    clip = "00112233-4455-6677-8899-aabbccddeeff"
    def completed():
        deadline = time.monotonic() + 2
        while transcriber.status(clip)["status"] == "processing" and time.monotonic() < deadline:
            time.sleep(.01)
        return transcriber.status(clip)
    try:
        assert transcriber.schedule(clip, b"audio", "audio/webm")
        assert completed()["status"] == "error"
        assert "engine missing" in transcriber.status(clip)["error"]
        assert transcriber.schedule(clip, b"audio", "audio/webm")
        assert completed()["status"] == "ready"
        assert "error" not in transcriber.status(clip)
    finally:
        transcriber.close()
