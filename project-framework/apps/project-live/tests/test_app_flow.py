"""End to end, no UI: teach two songs from audio files, then play a
different-sounding performance of one and check the show follows it."""
import sys
from pathlib import Path

import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lab" / "scripts"))
from conductor.model import songs as songlib  # noqa: E402
from conductor.modules.ai.listener import Listener, LEAD_SEC  # noqa: E402
from conductor.model.show import Show  # noqa: E402
from conductor.recognition.music.features import SR, HOP  # noqa: E402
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


def test_teach_without_clicks_finds_cues_from_the_lyrics():
    """auto_cues replays the recording through the lyric follower; a stand-in speech model 'hears' each slide in turn."""
    import numpy as np
    from conductor.modules.ai.listener import auto_cues, LYRIC_EVERY, LYRIC_WIN, CUE_BACK
    slides = ["amazing grace how sweet the sound", "that saved a wretch like me",
              "i once was lost but now am found", "was blind but now i see"]
    heard = iter(["amazing grace how sweet the sound", "how sweet the sound that saved a wretch",
                  "a wretch like me i once was lost", "once was lost but now am found",
                  "amazing grace how sweet",                   # a misheard echo of slide 1: must not step back
                  "but now am found was blind but now i see"] + ["was blind but now i see"] * 10)
    y = np.full(int((LYRIC_WIN + 15 * LYRIC_EVERY) * SR), 0.1, dtype=np.float32)
    cues = auto_cues(y, "s", slides, lambda chunk: next(heard))
    order = [c["slide"] for c in cues]
    assert order == sorted(set(order)) and order[-1] == 3, cues      # forward only, reaches the last slide
    ends = [LYRIC_WIN + k * LYRIC_EVERY - CUE_BACK for k in range(16)]
    assert all(any(abs(c["t"] - e) < 0.01 for e in ends) for c in cues), cues   # at a window's end, minus CUE_BACK
