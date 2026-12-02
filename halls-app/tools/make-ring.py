#!/usr/bin/env python3
"""
Generates assets/sounds/ring.wav: the sound a hall's phone makes while a
booking request waits for its answer. A warm, bell-like phrase that repeats
with a short rest, long enough (about half a minute) that one notification
rings for a good while, and ending in silence so it loops cleanly in the app.

    python3 tools/make-ring.py
"""
import os
import wave

import numpy as np

RATE = 22050
BAR = 2.4  # seconds: the phrase, then a rest
BARS = 12
# (start in seconds, frequency): E5 G#5 B5, then G#5 B5 E6
PHRASE = [(0.00, 659.25), (0.20, 830.61), (0.40, 987.77), (0.78, 830.61), (0.98, 987.77), (1.18, 1318.51)]


def note(freq: float, length: float = 1.0) -> np.ndarray:
    t = np.arange(int(RATE * length)) / RATE
    # A soft 5 ms attack, then a bell's decay; the overtones die sooner than the tone itself.
    attack = 1 - np.exp(-t * 220)
    tone = np.sin(2 * np.pi * freq * t) * np.exp(-t * 5.5)
    tone += 0.32 * np.sin(2 * np.pi * 2 * freq * t) * np.exp(-t * 9)
    tone += 0.10 * np.sin(2 * np.pi * 3.01 * freq * t) * np.exp(-t * 14)
    return tone * attack


def main() -> None:
    bar = np.zeros(int(RATE * BAR))
    for start, freq in PHRASE:
        n = note(freq)
        i = int(start * RATE)
        n = n[: len(bar) - i]
        bar[i : i + len(n)] += n
    # The last few milliseconds fade to nothing, so the loop point is silent.
    fade = int(RATE * 0.03)
    bar[-fade:] *= np.linspace(1, 0, fade)
    sound = np.tile(bar, BARS)
    sound *= 0.7 / np.max(np.abs(sound))  # about -3 dBFS: loud, never clipped
    pcm = (sound * 32767).astype('<i2')

    out = os.path.join(os.path.dirname(__file__), '..', 'assets', 'sounds', 'ring.wav')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with wave.open(out, 'wb') as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(pcm.tobytes())
    rms = float(np.sqrt(np.mean(sound**2)))
    print(f'{os.path.normpath(out)}: {len(pcm) / RATE:.1f} s, {os.path.getsize(out) / 1024:.0f} KB, peak {np.max(np.abs(sound)):.2f}, rms {rms:.3f}, ends at {abs(int(pcm[-1]))}')


if __name__ == '__main__':
    main()
