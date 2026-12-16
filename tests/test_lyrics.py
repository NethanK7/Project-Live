import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from conductor.model.songs import SAMPLES, parse_text  # noqa: E402
from conductor.recognition.lyrics import LyricIndex, LyricTracker  # noqa: E402


def index():
    return LyricIndex([{"song_id": t, "title": t, "slides": [s for sec in parse_text(text) for s in sec["slides"]]}
                       for t, _, text in SAMPLES])


def feed(t, *windows):
    """Feed windows; return the slide after each one."""
    return [(t.update(w), t.slide)[1] for w in windows]


def test_names_song_and_follows_forward_from_imperfect_text():
    t = LyricTracker(index())
    assert t.update("la la something unrelated entirely") is None and t.song is None
    feed(t, "amazing grace how sweet the sound", "amazing grace how sweet the sound that saved a wretch")
    assert t.song == "Amazing Grace" and t.slide == 0
    # "i'm" for "am", a word missing: still the next slide
    assert feed(t, "i once was lost but now i'm found", "lost but now i'm found was blind but now i see")[-1] in (1, 2)
    assert feed(t, "twas grace that taught my heart to fear", "grace that taught my heart to fear and grace")[-1] == 2


def test_echoes_do_not_move_back_but_a_real_repeat_does():
    t = LyricTracker(index())
    feed(t, "amazing grace how sweet the sound", "amazing grace how sweet the sound that saved a wretch like me",
         "i once was lost but now am found", "was blind but now i see")
    here = t.slide
    assert here >= 1
    assert feed(t, "that saved a wretch like me")[-1] == here               # one window of old words: an echo
    back = feed(t, "amazing grace how sweet the sound", "amazing grace how sweet the sound that saved",
                "how sweet the sound that saved a wretch like me", "amazing grace how sweet the sound")
    assert back[-1] == 0                                                    # the band really went back


def test_short_or_unrelated_fragments_never_move_the_slide():
    t = LyricTracker(index())
    feed(t, "amazing grace how sweet the sound that saved a wretch like me", "amazing grace how sweet the sound")
    here = t.slide
    assert feed(t, "holy holy holy", "oh", "yeah", "the", "music playing loud")[-1] == here
    assert t.song == "Amazing Grace"


def test_switches_song_after_the_old_one_stops_matching():
    t = LyricTracker(index())
    feed(t, "amazing grace how sweet the sound that saved a wretch like me", "amazing grace how sweet the sound")
    feed(t, "holy holy holy lord god almighty", "early in the morning our song shall rise to thee",
         "holy holy holy merciful and mighty", "god in three persons blessed trinity",
         "holy holy holy all the saints adore thee", "casting down their golden crowns around the glassy sea")
    assert t.song == "Holy, Holy, Holy" and t.slide is not None


@pytest.mark.skipif(sys.platform != "darwin", reason="uses the macOS speech synthesiser")
def test_real_speech_through_the_model(tmp_path):
    """Spoken lyrics from the Mac's voice, through Whisper, to the right slide."""
    import librosa
    from conductor.recognition.lyrics import Transcriber
    wav = tmp_path / "say.aiff"
    subprocess.run(["say", "-o", str(wav), "Through many dangers, toils and snares, I have already come"], check=True)
    y, _ = librosa.load(str(wav), sr=16000, mono=True)
    heard = Transcriber("base.en").text(y)
    r = LyricTracker(index()).update(heard)
    assert r and r["song"] == "Amazing Grace" and r["slide"] in (4, 5), heard


@pytest.mark.skipif(sys.platform != "darwin", reason="uses the macOS speech synthesiser")
def test_listener_follows_sung_lyrics_in_auto_mode(tmp_path, monkeypatch):
    """End to end with no recording of the song: audio file -> Whisper -> slides change by themselves."""
    from conductor.model import songs as songlib
    from conductor.modules.ai.listener import Listener
    from conductor.model.show import Show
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
