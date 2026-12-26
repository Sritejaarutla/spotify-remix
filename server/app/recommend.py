"""Two signals decide what to suggest:

- sound: genre, moods, tempo, energy and artist in common with what you like
- company: how often a track sits next to your tracks in people's playlists
"""
from collections import Counter
from collections.abc import Callable
from itertools import permutations
from math import sqrt


def close(a: float | None, b: float | None, span: float) -> float:
    return 0 if a is None or b is None else max(0, 1 - abs(a - b) / span)


def sound_match(a: dict, b: dict) -> float:
    same_genre = a.get("genre") and a["genre"] == b.get("genre")
    return (
        (1 if same_genre else 0)
        + (0.6 if a["artist"] == b["artist"] else 0)
        + 0.5 * len(set(a.get("moods", [])) & set(b.get("moods", [])))
        + 0.5 * close(a.get("bpm"), b.get("bpm"), 50)
        + 0.5 * close(a.get("energy"), b.get("energy"), 0.6)
    )


def company_of(playlists: list[list]) -> Callable:
    """Returns company(a, b), from 0 (never together) to 1 (always together)."""
    together, count = Counter(), Counter()
    for tracks in playlists:
        unique = set(tracks)
        count.update(unique)
        together.update(permutations(unique, 2))
    return lambda a, b: together[a, b] / sqrt((count[a] or 1) * (count[b] or 1))


def recommend(tracks: list[dict], seeds: dict, company: Callable = lambda a, b: 0, limit: int = 8) -> list[tuple[dict, str]]:
    """`seeds` maps track ids to weights. Seeds themselves are never suggested.
    Returns (track, title of the seed it is closest to)."""
    liked = [t for t in tracks if seeds.get(t["_id"], 0) > 0]
    if not liked:
        return []
    ranked = []
    for track in tracks:
        if track["_id"] in seeds:
            continue
        scores = [seeds[s["_id"]] * (sound_match(s, track) + 2 * company(s["_id"], track["_id"])) for s in liked]
        best = max(scores)
        # Mostly the closest match, so varied taste does not average out to bland.
        score = best * 0.6 + sum(scores) / len(scores) * 0.4
        ranked.append((score, track["plays"], track, liked[scores.index(best)]["title"]))
    ranked.sort(key=lambda r: r[:2], reverse=True)
    return [(track, because) for _, _, track, because in ranked[:limit]]
