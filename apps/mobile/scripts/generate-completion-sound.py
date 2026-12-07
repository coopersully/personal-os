"""Synthesizes nohmi's completion sound: a short, soft, wooden tick (no samples, no license).

Run: python3 apps/mobile/scripts/generate-completion-sound.py
"""
import math
import struct
import wave
from pathlib import Path

RATE = 44100
LENGTH = 0.09  # seconds
OUT = Path(__file__).resolve().parent.parent / "assets" / "sounds" / "complete.wav"

frames = []
for i in range(int(RATE * LENGTH)):
    t = i / RATE
    attack = min(1.0, t / 0.002)
    body = math.exp(-t * 55) * (0.7 * math.sin(2 * math.pi * 880 * t) + 0.3 * math.sin(2 * math.pi * 1320 * t))
    sample = 0.22 * attack * body
    frames.append(struct.pack("<h", int(max(-1.0, min(1.0, sample)) * 32767)))

OUT.parent.mkdir(parents=True, exist_ok=True)
with wave.open(str(OUT), "wb") as out:
    out.setnchannels(1)
    out.setsampwidth(2)
    out.setframerate(RATE)
    out.writeframes(b"".join(frames))
print(f"wrote {OUT}")
