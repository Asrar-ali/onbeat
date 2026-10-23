"""Speed changes that keep the pitch (Rubber Band's R3 engine; WSOLA warbled on slowed Turbo voices), and the clip's audio format: WAV, or smaller Ogg Opus / MP3 when the app asks."""
import io
import os
import subprocess
import tempfile

import numpy as np
import soundfile as sf

RUBBERBAND = os.environ.get("RUBBERBAND", "rubberband")


def rubberband_args(speed: float, src: str, dst: str) -> list[str]:
    return [RUBBERBAND, "--quiet", "--fine", "--tempo", f"{speed:g}", src, dst]


def change_speed(samples: np.ndarray, sr: int, speed: float) -> np.ndarray:
    if speed == 1.0:
        return samples
    with tempfile.TemporaryDirectory() as d:
        src, dst = os.path.join(d, "in.wav"), os.path.join(d, "out.wav")
        sf.write(src, samples, sr, subtype="FLOAT")
        subprocess.run(rubberband_args(speed, src, dst), check=True, capture_output=True)
        out, _ = sf.read(dst, dtype="float32")
    return out if out.ndim == 1 else out.mean(axis=1)


def to_wav_bytes(samples: np.ndarray, sr: int) -> bytes:
    buf = io.BytesIO()
    sf.write(buf, np.clip(samples, -1.0, 1.0), sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


# libsndfile's name for each format and subtype, and the Content-Type the app is told.
ENCODINGS = {
    "wav": ("WAV", "PCM_16", "audio/wav"),
    "opus": ("OGG", "OPUS", "audio/ogg"),
    "mp3": ("MP3", "MPEG_LAYER_III", "audio/mpeg"),
}
# What to try, in order, before falling back to WAV. The app decodes whatever Content-Type comes
# back, so a server whose libsndfile can't write Opus (or MP3) still answers, with the next one down.
FALLBACKS = {"opus": ("opus", "mp3"), "mp3": ("mp3",), "wav": ()}


def _encode(samples: np.ndarray, sr: int, kind: str) -> bytes:
    container, subtype, _ = ENCODINGS[kind]
    buf = io.BytesIO()
    sf.write(buf, np.clip(samples, -1.0, 1.0), sr, format=container, subtype=subtype)
    return buf.getvalue()


def to_audio_bytes(samples: np.ndarray, sr: int, fmt: str = "wav") -> tuple[bytes, str]:
    """(the clip, its Content-Type) in the format asked for: "wav" (the default), "opus" (Ogg Opus) or "mp3"."""
    for kind in FALLBACKS[fmt]:
        try:
            return _encode(samples, sr, kind), ENCODINGS[kind][2]
        except (RuntimeError, ValueError):
            continue
    return _encode(samples, sr, "wav"), ENCODINGS["wav"][2]
