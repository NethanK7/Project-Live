"""End to end, no UI: teach two songs from audio files, then play a
different-sounding performance of one and check the show follows it."""
import sys
from pathlib import Path

import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))
from core import songs as songlib  # noqa: E402
from core.listener import Listener, LEAD_SEC  # noqa: E402
from core.show import Show  # noqa: E402
from engine.features import SR, HOP  # noqa: E402
from make_test_audio import SONGS, render  # noqa: E402

TEXT = "\n\n".join(f"[Part {i + 1}]\nline {i + 1}" for i in range(6))
CUE_T = [2.0, 10.0, 18.0, 26.0, 34.0, 42.0]


def test_teach_then_follow(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    show = Show()
    show.songs.clear()
    show.ai["lyrics"] = False                    # music matching only (no speech model in this test)
    listener = Listener(show)

    for key in ("song_a", "song_b"):
        wav = tmp_path / f"{key}.wav"
        sf.write(wav, render(SONGS[key])[0], SR)
        sid = show.save_song(None, key, "", TEXT)
        listener.start("record", source="file", path=str(wav), song=sid, speed=0, play=False)
        listener.join()
        assert show.songs[sid]["ref"], list(show.log)
        show.songs[sid]["cues"] = [{"slide": i, "t": t} for i, t in enumerate(CUE_T)]
        songlib.save(show.songs[sid])

    # A "live" version of song_b: other timbre, 2 semitones up, 8% faster, noisy.
    tempo = 1.08
    live = tmp_path / "live.wav"
    sf.write(live, render(SONGS["song_b"], 2, tempo, harmonics=(1.0, 0.7, 0.4, 0.2), noise_snr_db=15)[0], SR)

    changes, go = [], show.go

    def spy(song_id, slide, by="operator"):
        changes.append((listener.n * HOP / SR, song_id, slide))
        go(song_id, slide, by)

    show.go = spy
    show.set_setlist(["song-b"])                 # only song_b is on today's setlist
    show.set_mode("auto")
    listener.start("listen", source="file", path=str(live), speed=0, play=False)
    listener.join()

    assert [r["song_id"] for r in listener.refs] == ["song-b"]
    assert changes, list(show.log)
    assert all(sid == "song-b" for _, sid, _ in changes)
    seen = {slide: t for t, _, slide in reversed(changes)}      # first time each slide went live
    for slide, cue in enumerate(CUE_T[2:], start=2):             # slides after identification
        expected = (cue - LEAD_SEC) / tempo
        assert abs(seen[slide] - expected) < 1.0, (slide, seen[slide], expected)
