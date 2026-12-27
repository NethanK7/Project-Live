"""Things that must not go wrong in a live service: a crash, a dropped
audio interface, the wrong input channel."""
import queue
import sys
import time
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from conductor.model import songs as songlib  # noqa: E402
from conductor.modules.sound.devices import MicSource  # noqa: E402
from conductor.model.show import Show  # noqa: E402
from conductor.modules.sound import input as input_mod  # noqa: E402
from conductor.modules.sound.devices import HOP  # noqa: E402


@pytest.fixture
def lib(tmp_path, monkeypatch):
    monkeypatch.setattr(songlib, "SONG_DIR", tmp_path / "songs")
    monkeypatch.setattr(songlib, "REF_DIR", tmp_path / "refs")
    return tmp_path


def test_restart_brings_back_what_was_on_air(lib):
    a = Show()
    a.go("amazing-grace", 3)
    a.set_message(True, "Welcome")
    a.set_prop("logo", True)
    b = Show()                                       # a new engine process after a crash
    assert b.restore_session()
    assert b.live == {"song": "amazing-grace", "slide": 3}
    assert b.message["on"] and b.props["logo"]
    assert b.snapshot()["output"]["text"].startswith("How precious")


def test_an_old_session_is_not_restored(lib):
    a = Show()
    a.go("amazing-grace", 2)
    saved = songlib.read_json(songlib.base() / "session.json", {})
    saved["saved_at"] -= 2 * 3600
    songlib.write_json(songlib.base() / "session.json", saved)
    b = Show()
    assert b.restore_session() is None and b.live["song"] is None


def test_channel_picks_one_input_or_mixes():
    q = queue.Queue()
    block = np.stack([np.full(4, 1.0), np.full(4, 3.0), np.full(4, 5.0)], axis=1).astype(np.float32)
    MicSource(q, channel=1)._cb(block, 4, None, None)
    MicSource(q, channel=None)._cb(block, 4, None, None)
    assert np.allclose(q.get(), 3.0) and np.allclose(q.get(), 3.0)       # input 2 only; mean of all three


class FlakySource:
    """Delivers audio, goes silent like an unplugged interface, then comes back after a reconnect."""
    kind = "mic"
    sr = 22050
    starts = 0

    def __init__(self, q, *a, **k):
        self.q, self.dead = q, False
        self.running = True

    def start(self, rescan=False):
        FlakySource.starts += 1
        self.dead = FlakySource.starts == 2          # the first reconnect fails, the second works
        import threading
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self):
        t0 = time.monotonic()
        while self.running:
            if not self.dead and not (FlakySource.starts == 1 and 0.5 < time.monotonic() - t0):
                self.q.put(np.zeros(HOP, dtype=np.float32))
            time.sleep(HOP / 22050)

    def alive(self):
        return not self.dead and not (FlakySource.starts == 1)

    def stop(self):
        self.running = False


def test_lost_input_is_reported_and_reconnected(lib, monkeypatch):
    monkeypatch.setattr(input_mod, "MicSource", FlakySource)
    show = Show()
    heard = []
    show.events.on("audio", heard.append)                # the lights hear the band through this
    inp = input_mod.AudioInput(show)
    inp.start(device=0)
    deadline = time.time() + 12
    while time.time() < deadline and not any("back" in e["text"] for e in show.log):
        time.sleep(0.2)
    inp.stop()
    texts = [e["text"] for e in show.log]
    assert any("Audio input lost" in t for t in texts), texts
    assert any("Audio input is back" in t for t in texts), texts
    assert FlakySource.starts >= 3                    # first start, a failed retry, a working retry
    assert heard and all(len(b) == HOP for b in heard)
