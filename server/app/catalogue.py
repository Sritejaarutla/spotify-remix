"""Original tracks by invented artists, composed by tools/make_music.py.

file | title | artist | genre | moods | energy | colours | starting plays
"""
import json
from pathlib import Path

MEDIA = Path(__file__).resolve().parents[1] / "media"
AUDIO = json.loads((MEDIA / "audio.json").read_text(encoding="utf-8"))

ROWS = """
night-bus-home|Night Bus Home|Kacheguda Tapes|Lo-fi|mellow, night|0.3|#1f2a52,#f0a35e,#f4e3c1|48
chai-at-four|Chai at Four|Kacheguda Tapes|Lo-fi|mellow, warm|0.28|#8c3b2a,#f3c98b,#fff1dc|45
rain-on-tin|Rain on Tin|Meghna Loops|Lo-fi|mellow, rainy|0.22|#30475e,#9fc3cf,#f1f1e8|41
neon-toll-gate|Neon Toll Gate|Vector Rani|Synthwave|night, driving|0.72|#2b1055,#ff4f8b,#ffd166|52
outer-ring-road|Outer Ring Road|Vector Rani|Synthwave|night, driving|0.78|#0b3954,#ff6b35,#efefd0|47
arcade-monsoon|Arcade Monsoon|Pixel Nagaram|Synthwave|bright, driving|0.8|#006d77,#ffdd00,#ff5d8f|39
charminar-dub|Charminar Dub|Low Ceiling|Dub|deep, warm|0.45|#354f2b,#f2c14e,#d1495b|36
slow-lift|Slow Lift|Low Ceiling|Dub|deep, mellow|0.38|#3d2b56,#8ecae6,#ffb703|31
warehouse-nine|Warehouse Nine|Shift Bell|Techno|driving, deep|0.92|#111111,#e63946,#f1faee|44
copper-wire|Copper Wire|Shift Bell|Techno|driving, night|0.95|#5f2c0c,#ff9f1c,#cbf3f0|37
still-lake|Still Lake|Anahita Sen|Ambient|calm, warm|0.08|#28536b,#c2d3cd,#f6f0ed|34
paper-planets|Paper Planets|Anahita Sen|Ambient|calm, night|0.1|#22223b,#c9ada7,#f2e9e4|33
kite-day|Kite Day|The Terrace Club|Indie Pop|bright, warm|0.62|#118ab2,#ffd166,#ef476f|42
second-breakfast|Second Breakfast|The Terrace Club|Indie Pop|bright, warm|0.6|#ee6c4d,#e0fbfc,#293241|40
loud-bazaar|Loud Bazaar|Meghna Loops|Breakbeat|bright, driving|0.7|#6a040f,#faa307,#ffe8d6|35
tape-fire|Tape Fire|Pixel Nagaram|Breakbeat|driving, deep|0.74|#264027,#ff7b00,#f5ebe0|32
"""


def track(row: str) -> dict:
    key, title, artist, genre, moods, energy, colors, plays = row.split("|")
    return {
        "source": "library", "key": key, "title": title, "artist": artist, "genre": genre,
        "moods": moods.split(", "), "energy": float(energy), "colors": colors.split(","), "plays": int(plays),
        **AUDIO[key],  # tempo, length and waveform
    }


LIBRARY = [track(row) for row in ROWS.strip().splitlines()]

STARTER_PLAYLISTS = [
    ("Last Metro", "For the ride back.",
     ["night-bus-home", "neon-toll-gate", "paper-planets", "slow-lift", "outer-ring-road"]),
    ("Ship It", "Heads down until the build is green.",
     ["warehouse-nine", "copper-wire", "tape-fire", "arcade-monsoon", "loud-bazaar"]),
    ("Balcony Weather", "Sun out, feet up.",
     ["kite-day", "second-breakfast", "chai-at-four", "charminar-dub"]),
]
