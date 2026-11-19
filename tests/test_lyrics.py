import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from core.songs import SAMPLES, parse_text  # noqa: E402
from engine.lyrics import LyricIndex, LyricTracker  # noqa: E402


def index():
    return LyricIndex([{"song_id": t, "title": t, "slides": [s for sec in parse_text(text) for s in sec["slides"]]}
                       for t, _, text in SAMPLES])


def test_names_song_and_slide_from_imperfect_text():
    t = LyricTracker(index())
    assert t.update("la la something unrelated entirely") is None
    r = t.update("amazing grace how sweet the sound that saved a wretch")     # mid-slide, a word missing
    assert r and r["song"] == "Amazing Grace" and r["slide"] == 0
    assert t.update("how sweet the sound that saved a wretch like me") == \
        {"song": "Amazing Grace", "slide": 1, "score": 100, "why": "previous slide finished"}
    r = t.update("i once was lost but now i'm found was blind but now i see")   # "i'm" for "am"
    assert r["slide"] == 2 and r["why"] == "previous slide finished"


def test_jumps_back_for_a_repeat_and_ignores_short_fragments():
    t = LyricTracker(index())
    t.update("amazing grace how sweet the sound that saved a wretch like me")
    t.update("through many dangers toils and snares")
    assert t.slide == 4
    assert t.update("and then amazing grace how sweet the sound") is None       # once could be an echo
    r = t.update("the sound amazing grace how sweet the sound that saved")      # twice: the band went back
    assert r["slide"] == 0
    assert t.update("holy holy holy") is None                                 # too short to mean anything
    assert t.song == "Amazing Grace"


def test_switches_song_after_the_old_one_stops_matching():
    t = LyricTracker(index())
    t.update("amazing grace how sweet the sound that saved a wretch like me")
    out = [t.update(x) for x in ("holy holy holy lord god almighty",
                                 "early in the morning our song shall rise to thee",
                                 "holy holy holy merciful and mighty",
                                 "god in three persons blessed trinity holy holy holy all the saints adore thee")]
    assert t.song == "Holy, Holy, Holy" and out[-1]["song"] == "Holy, Holy, Holy"


@pytest.mark.skipif(sys.platform != "darwin", reason="uses the macOS speech synthesiser")
def test_real_speech_through_the_model(tmp_path):
    """Spoken lyrics from the Mac's voice, through Whisper, to the right slide."""
    import librosa
    from engine.lyrics import Transcriber
    wav = tmp_path / "say.aiff"
    subprocess.run(["say", "-o", str(wav), "Through many dangers, toils and snares, I have already come"], check=True)
    y, _ = librosa.load(str(wav), sr=16000, mono=True)
    heard = Transcriber("base.en").text(y)
    r = LyricTracker(index()).update(heard)
    assert r and r["song"] == "Amazing Grace" and r["slide"] in (4, 5), heard


@pytest.mark.skipif(sys.platform != "darwin", reason="uses the macOS speech synthesiser")
def test_listener_follows_sung_lyrics_in_auto_mode(tmp_path, monkeypatch):
    """End to end with no recording of the song: audio file -> Whisper -> slides change by themselves."""
    from core import songs as songlib
    from core.listener import Listener
    from core.show import Show
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    monkeypatch.setenv("PL_MUTE", "1")
    wav = tmp_path / "sung.aiff"
    subprocess.run(["say", "-r", "160", "-o", str(wav),
                    "Amazing grace, how sweet the sound, that saved a wretch like me. [[slnc 500]] "
                    "I once was lost, but now am found, was blind, but now I see. [[slnc 500]] "
                    "Twas grace that taught my heart to fear, and grace my fears relieved. [[slnc 1500]]"], check=True)
    show = Show()
    show.ai.update(music=False, lyrics=True, model="base.en")
    show.set_setlist(["amazing-grace", "holy-holy-holy"])
    show.set_mode("auto")
    seen, go = [], show.go
    show.go = lambda song, slide, by="operator": (seen.append((song, slide, by)), go(song, slide, by))
    listener = Listener(show)
    listener.start("listen", source="file", path=str(wav), speed=1.0, play=False)
    listener.join()
    slides = [s for song, s, by in seen if song == "amazing-grace" and by == "auto"]
    assert slides and slides == sorted(slides), (seen, list(show.log))
    assert max(slides) >= 2, (seen, list(show.log))
