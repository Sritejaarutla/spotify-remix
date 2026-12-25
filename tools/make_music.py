"""Composes the library: every track is synthesised here from scratch, so the
music is original and free to share with the project.

    pip install numpy && python tools/make_music.py     (also needs ffmpeg)
"""
import json
import subprocess
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent.parent / "server" / "media" / "audio"
SCALES = {"minor": [0, 2, 3, 5, 7, 8, 10], "major": [0, 2, 4, 5, 7, 9, 11], "dorian": [0, 2, 3, 5, 7, 9, 10]}

# slug: bpm, root midi note, scale, chord degrees, drums, bass, lead, pad brightness, bars
TRACKS = {
    "night-bus-home": (84, 45, "dorian", [0, 3, 5, 4], "lofi", "slow", "keys", 0.35, 14),
    "chai-at-four": (78, 48, "major", [0, 5, 3, 4], "lofi", "slow", "keys", 0.3, 13),
    "rain-on-tin": (72, 43, "minor", [0, 5, 2, 6], "lofi", "slow", "bell", 0.25, 12),
    "neon-toll-gate": (112, 45, "minor", [0, 5, 2, 6], "four", "octave", "saw", 0.7, 20),
    "outer-ring-road": (118, 40, "minor", [0, 0, 5, 6], "four", "octave", "saw", 0.75, 20),
    "arcade-monsoon": (124, 47, "dorian", [0, 6, 3, 4], "four", "octave", "square", 0.8, 22),
    "charminar-dub": (90, 43, "minor", [0, 3, 0, 4], "dub", "dub", "bell", 0.4, 15),
    "slow-lift": (86, 41, "dorian", [0, 0, 3, 6], "dub", "dub", "keys", 0.35, 14),
    "warehouse-nine": (128, 38, "minor", [0, 0, 5, 0], "techno", "pulse", "square", 0.6, 22),
    "copper-wire": (132, 41, "minor", [0, 6, 0, 5], "techno", "pulse", "bell", 0.65, 22),
    "still-lake": (60, 48, "major", [0, 4, 5, 3], None, "slow", "bell", 0.2, 10),
    "paper-planets": (64, 45, "major", [0, 2, 3, 4], None, "slow", "keys", 0.22, 11),
    "kite-day": (104, 50, "major", [0, 4, 5, 3], "pop", "walk", "square", 0.6, 18),
    "second-breakfast": (110, 48, "major", [0, 5, 3, 4], "pop", "walk", "keys", 0.55, 19),
    "loud-bazaar": (96, 45, "dorian", [0, 6, 5, 6], "break", "dub", "saw", 0.65, 16),
    "tape-fire": (100, 43, "minor", [0, 5, 6, 0], "break", "walk", "square", 0.7, 17),
}
DRUMS = {  # sixteenth-note steps: kick, snare, hat
    "lofi": ([0, 7, 10], [4, 12], range(0, 16, 2)),
    "four": ([0, 4, 8, 12], [4, 12], range(2, 16, 4)),
    "dub": ([0, 8], [8], [2, 6, 10, 14]),
    "techno": ([0, 4, 8, 12], [], [2, 3, 6, 10, 11, 14]),
    "pop": ([0, 6, 8], [4, 12], range(0, 16, 2)),
    "break": ([0, 2, 10], [4, 12, 15], range(0, 16, 2)),
}


def hz(note):
    return 440 * 2 ** ((note - 69) / 12)


def smooth(x, k):
    """Cheap low-pass: an FFT roll-off with cut-off frequency k in Hz."""
    spec = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(spec / (1 + (f / k) ** 4), len(x))


def tone(kind, freq, seconds):
    t = np.arange(int(seconds * SR)) / SR
    p = 2 * np.pi * freq * t
    if kind == "bell":
        return (np.sin(p + 1.6 * np.sin(p * 3.01) * np.exp(-t * 5))) * np.exp(-t * 3)
    if kind == "keys":
        return (np.sin(p) + 0.35 * np.sin(2 * p) + 0.12 * np.sin(3 * p)) * np.exp(-t * 3.5)
    harmonics = range(1, 14) if kind == "saw" else range(1, 14, 2)
    wave = sum(np.sin(p * h) / h for h in harmonics if freq * h < 9000)
    return 0.55 * wave * np.exp(-t * 3)


def compose(slug, spec):
    bpm, root, scale_name, chords, drums, bass, lead, bright, bars = spec
    rng = np.random.default_rng(sum(map(ord, slug)))
    scale, step = SCALES[scale_name], 60 / bpm / 4
    total = int(bars * 16 * step * SR) + SR * 3
    parts = {k: np.zeros(total) for k in ("pad", "bass", "lead", "kick", "snare", "hat")}

    def put(part, start, sound, gain=1.0):
        a = int(start * SR)
        sound = sound[: max(0, total - a)]
        n = min(len(sound), 200)
        sound = sound.copy()
        sound[:n] *= np.linspace(0, 1, n)
        sound[-n:] *= np.linspace(1, 0, n)
        parts[part][a : a + len(sound)] += sound * gain

    def note(degree, octave=0):
        return root + 12 * (octave + degree // 7) + scale[degree % 7]

    motif = [(int(s), int(rng.integers(0, 7))) for s in sorted(rng.choice(np.arange(0, 32, 2), 9, replace=False))]
    for bar in range(bars):
        at, chord = bar * 16 * step, chords[bar % 4]
        length = 16 * step
        t = np.arange(int(length * 1.08 * SR)) / SR
        env = np.minimum(1, t / 0.25) * np.minimum(1, (t[-1] - t) / 0.35)
        for d in (0, 2, 4, 6):
            f = hz(note(chord + d, 1))
            for detune in (0.997, 1.004):
                put("pad", at, env * sum(np.sin(2 * np.pi * f * detune * h * t) / h**1.6 for h in range(1, 7)), 0.09)
        low = {"slow": [(0, 0, 7), (10, 4, 5)], "octave": [(s, 0 if s % 4 else 7, 1.6) for s in range(0, 16, 2)],
               "dub": [(0, 0, 3), (3, 0, 2), (6, 2, 3), (11, 4, 3)], "pulse": [(s, 0, 1.2) for s in range(16) if s % 4],
               "walk": [(0, 0, 3), (4, 2, 3), (8, 4, 3), (12, 2, 3)]}[bass]
        if bar >= 2:
            for s, d, n in low:
                f, dur = hz(note(chord + d, -1 if root > 44 else 0)), n * step
                tt = np.arange(int(dur * SR)) / SR
                put("bass", at + s * step, (np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(4 * np.pi * f * tt)) * np.exp(-tt * 1.5), 0.55)
        if bar >= 4 and bar < bars - 1 and bar % 8 != 7:
            for s, d in motif:
                if s // 16 == bar % 2:
                    put("lead", at + (s % 16) * step, tone(lead, hz(note(chord + d, 2)), 5 * step + 0.4), 0.2)
        if drums and 1 < bar < bars - 1:
            kicks, snares, hats = DRUMS[drums]
            swing = step * 0.28 if drums == "lofi" else 0
            for s in kicks:
                tt = np.arange(int(0.32 * SR)) / SR
                put("kick", at + s * step, np.sin(2 * np.pi * (48 * tt + 9 * (1 - np.exp(-tt * 28)))) * np.exp(-tt * 9), 0.85)
            for s in snares:
                tt = np.arange(int(0.22 * SR)) / SR
                put("snare", at + s * step, (rng.normal(size=len(tt)) * 0.5 + np.sin(2 * np.pi * 185 * tt)) * np.exp(-tt * 20), 0.34)
            for s in hats:
                tt = np.arange(int(0.06 * SR)) / SR
                put("hat", at + s * step + (swing if s % 4 else 0), np.diff(rng.normal(size=len(tt) + 1)) * np.exp(-tt * 70), 0.13)

    duck = np.ones(total)
    if drums in ("four", "techno"):
        phase = (np.arange(total) / SR) % (4 * step) / (4 * step)
        duck = 0.4 + 0.6 * np.minimum(1, phase * 2.2)
    pad = smooth(parts["pad"], 500 + 3500 * bright) * duck
    melody = smooth(parts["lead"], 2500 + 5000 * bright)
    dry = pad + parts["bass"] * duck + parts["kick"] + smooth(parts["snare"], 7000) + parts["hat"]
    wide = []
    for side in (0, 1):  # a slightly different echo on each side
        echo = np.zeros(total)
        for i in range(1, 5):
            shift = int((3 + side * 0.06) * step * i * SR)
            echo[shift:] += melody[: total - shift] * 0.42**i
        tail = smooth(pad, 1800)
        wide.append(dry + melody * 0.9 + echo + 0.35 * np.roll(tail, int(SR * (0.031 + 0.017 * side))))
    mix = np.stack(wide, axis=1)
    fade = int(2.5 * SR)
    mix[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 1.5
    mix = np.tanh(mix / np.abs(mix).max() * 1.7)
    return (mix / np.abs(mix).max() * 0.86 * 32767).astype("<i2")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    meta = {}
    for slug, spec in TRACKS.items():
        audio = compose(slug, spec)
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-",
             "-b:a", "96k", "-map_metadata", "-1", str(OUT / f"{slug}.mp3")],
            input=audio.tobytes(), check=True)
        blocks = np.array_split(np.abs(audio.astype(float)).max(axis=1), 96)
        peaks = np.array([np.sqrt((b**2).mean()) for b in blocks])
        meta[slug] = {"bpm": spec[0], "duration": round(len(audio) / SR, 2),
                      "peaks": [int(v) for v in np.round(peaks / peaks.max() * 100)]}
        print(slug, meta[slug]["duration"])
    (OUT.parent / "audio.json").write_text(json.dumps(meta, indent=0).replace(",\n", ",") + "\n")


if __name__ == "__main__":
    main()
