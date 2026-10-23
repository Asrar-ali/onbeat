import io
import os
import shutil

import numpy as np
import pytest
import soundfile as sf

import speed
from speed import change_speed, rubberband_args, to_audio_bytes, to_wav_bytes


def test_rubberband_args_use_the_r3_engine_and_keep_pitch():
    assert rubberband_args(0.85, "in.wav", "out.wav")[1:] == ["--quiet", "--fine", "--tempo", "0.85", "in.wav", "out.wav"]


def test_normal_speed_is_untouched():
    x = np.linspace(-0.5, 0.5, 2400, dtype=np.float32)
    assert change_speed(x, 24000, 1.0) is x


def test_wav_bytes_are_16_bit_mono():
    data, sr = sf.read(io.BytesIO(to_wav_bytes(np.zeros(2400, dtype=np.float32), 24000)))
    info = sf.info(io.BytesIO(to_wav_bytes(np.zeros(2400, dtype=np.float32), 24000)))
    assert (sr, len(data), info.channels, info.subtype) == (24000, 2400, 1, "PCM_16")


@pytest.mark.skipif(not shutil.which(os.environ.get("RUBBERBAND", "rubberband")), reason="Rubber Band not installed")
def test_slower_is_longer_and_faster_is_shorter():
    t = np.arange(24000) / 24000
    tone = (0.3 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    assert abs(len(change_speed(tone, 24000, 0.85)) - 24000 / 0.85) < 600
    assert abs(len(change_speed(tone, 24000, 1.15)) - 24000 / 1.15) < 600


def _tone(n=2400):
    return (0.3 * np.sin(2 * np.pi * 220 * np.arange(n) / 24000)).astype(np.float32)


def _info(data: bytes):
    return sf.info(io.BytesIO(data))


def test_format_opus_returns_audio_ogg_and_the_default_returns_audio_wav():
    if "OPUS" not in sf.available_subtypes("OGG"):
        pytest.skip("this libsndfile can't write Opus")
    data, content_type = to_audio_bytes(_tone(), 24000, "opus")
    assert content_type == "audio/ogg"
    assert (_info(data).format, _info(data).subtype) == ("OGG", "OPUS")
    data, content_type = to_audio_bytes(_tone(), 24000)
    assert content_type == "audio/wav"
    assert (_info(data).format, _info(data).subtype) == ("WAV", "PCM_16")


@pytest.mark.skipif("MP3" not in sf.available_formats(), reason="this libsndfile can't write MP3")
def test_format_mp3_returns_audio_mpeg():
    data, content_type = to_audio_bytes(_tone(), 24000, "mp3")
    assert content_type == "audio/mpeg"
    assert _info(data).format == "MP3"


@pytest.mark.skipif("OPUS" not in sf.available_subtypes("OGG"), reason="this libsndfile can't write Opus")
def test_opus_clip_is_much_smaller_than_the_wav_and_decodes_to_the_same_length():
    x = _tone(24000)
    wav, _ = to_audio_bytes(x, 24000, "wav")
    opus, _ = to_audio_bytes(x, 24000, "opus")
    assert len(opus) < len(wav) / 4
    back, sr = sf.read(io.BytesIO(opus), dtype="float32")
    assert sr == 24000 and abs(len(back) - len(x)) < 1000


def test_opus_falls_back_to_mp3_and_mp3_to_wav_when_the_encoder_is_missing(monkeypatch):
    real = speed._encode

    def no_opus(samples, sr, kind):
        if kind == "opus":
            raise RuntimeError("no Opus here")
        return real(samples, sr, kind)

    monkeypatch.setattr(speed, "_encode", no_opus)
    if "MP3" in sf.available_formats():
        assert to_audio_bytes(_tone(), 24000, "opus")[1] == "audio/mpeg"

    def nothing(samples, sr, kind):
        if kind != "wav":
            raise RuntimeError("nothing but WAV here")
        return real(samples, sr, kind)

    monkeypatch.setattr(speed, "_encode", nothing)
    assert to_audio_bytes(_tone(), 24000, "opus")[1] == "audio/wav"
    assert to_audio_bytes(_tone(), 24000, "mp3")[1] == "audio/wav"
