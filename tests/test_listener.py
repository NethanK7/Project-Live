import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.modules.ai.listener import Listener, slide_at  # noqa: E402
from conductor.model.show import Show  # noqa: E402


def test_slide_at_picks_latest_cue_at_or_before_time():
    cues = [(1.0, 0), (5.0, 1), (12.0, 2)]
    assert slide_at(cues, 0.5) is None
    assert slide_at(cues, 1.0) == 0
    assert slide_at(cues, 4.9) == 0
    assert slide_at(cues, 5.0) == 1
    assert slide_at(cues, 20.0) == 2


def test_listener_initial_state_and_finish_resets_key_and_tempo(tmp_path, monkeypatch):
    from conductor.model import songs

    monkeypatch.setattr(songs, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songs, "REF_DIR", tmp_path / "refs")
    show = Show()
    lst = Listener(show)
    lst.live_key = "E"
    lst.tempo = 124

    class DummySource:
        def stop(self):
            pass

    lst.source = DummySource()
    lst.mode = "monitor"
    lst._finish()
    assert lst.mode == "idle"
    assert lst.live_key is None
    assert lst.tempo is None
