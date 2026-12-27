"""Closed-set song identification with transposition estimation.

Two steps per reference song:
  1. Optimal Transposition Index (OTI): rotate the query's pitch-class
     profile through all 12 shifts and keep the shifts that best match the
     reference profile. The winning shift IS the key offset, so key
     estimation comes out of identification at no extra cost.
  2. Subsequence DTW on the shifted CENS sequence: find where in the
     reference the clip best fits, tolerating tempo differences. The
     normalised path cost ranks the songs; the path end gives a first
     position estimate to hand to the online tracker (Milestone 2).
"""
import numpy as np
import librosa

from .features import cens, profile, frames_to_seconds


def oti_shifts(ref_prof, q_prof, top=2):
    """Return the `top` shifts k such that roll(query, -k) best matches ref."""
    scores = np.array([np.dot(ref_prof, np.roll(q_prof, -k)) for k in range(12)])
    return list(np.argsort(scores)[::-1][:top]), scores


def signed(k):
    """Map a 0..11 shift to -5..+6 semitones."""
    return k - 12 if k > 6 else k


def match_song(ref, q_cens, q_prof, top_shifts=2, max_end_frame=None):
    shifts, _ = oti_shifts(ref["profile"], q_prof, top=top_shifts)
    best = None
    for k in shifts:
        q_rot = np.roll(q_cens, -k, axis=0)
        D, wp = librosa.sequence.dtw(X=q_rot, Y=ref["cens"], subseq=True, metric="cosine")
        # Repeat handling: a chorus looks the same every time it comes round,
        # so only accept end positions the band could have reached by now.
        last = D[-1, :max_end_frame] if max_end_frame else D[-1, :]
        end = int(np.argmin(last))
        cost = float(last[end]) / q_cens.shape[1]
        if best is None or cost < best["cost"]:
            best = {"song_id": ref["song_id"], "shift": int(k), "cost": cost, "end_frame": end}
    return best


def identify(y, library, timer=None, max_position_sec=None, prior=None):
    """Identify which reference song the audio clip `y` comes from.

    max_position_sec: if we know roughly how long the song has been playing,
    positions later than this are ruled out (elapsed-time limit).
    prior: {song_id: multiplier}. A multiplier below 1 favours that song,
    e.g. the next song on the setlist.
    """
    from .features import SR, HOP
    limit = max(1, int(max_position_sec * SR / HOP)) if max_position_sec else None
    def staged(name):
        return timer.stage(name) if timer else _null()

    with staged("features"):
        q_cens = cens(y)
        q_prof = profile(q_cens)

    with staged("identify"):
        results = [match_song(ref, q_cens, q_prof, max_end_frame=limit) for ref in library]
        for r in results:
            r["score"] = r["cost"] * (prior or {}).get(r["song_id"], 1.0)
        results.sort(key=lambda r: r["score"])

    best = results[0]
    second = results[1]["score"] if len(results) > 1 else best["score"] * 2
    confidence = (second - best["score"]) / second if second > 0 else 0.0
    return {
        "song_id": best["song_id"],
        "transposition": signed(best["shift"]),
        "position_sec": round(frames_to_seconds(best["end_frame"]), 2),
        "cost": round(best["cost"], 4),
        "confidence": round(confidence, 3),
        "ranking": [(r["song_id"], round(r["cost"], 4)) for r in results],
    }


class _null:
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False
