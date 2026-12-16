"""iPad / phone remote: who may reach what, which commands it may send, and the PIN lockout."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.server import PinGuard, remote_allowed, remote_cmd_ok  # noqa: E402


def test_only_this_mac_reaches_the_operator_and_the_remote_needs_turning_on():
    assert remote_allowed("127.0.0.1", "/ws", False)
    assert remote_allowed("::1", "/api/next", False)
    assert not remote_allowed("192.168.1.20", "/remote", False)        # remote off
    assert remote_allowed("192.168.1.20", "/remote", True)
    assert remote_allowed("192.168.1.20", "/rws", True)
    for path in ("/", "/ws", "/api/next", "/media/x", "/ui/app/core.js", "/audience"):
        assert not remote_allowed("192.168.1.20", path, True), path


def test_remote_may_run_the_show_but_not_change_files_or_settings():
    for c in ({"type": "step", "delta": 1}, {"type": "take"}, {"type": "go", "song": "a", "slide": 0},
              {"type": "light_look", "name": "Warm"}, {"type": "light_set", "key": "blackout", "value": True}):
        assert remote_cmd_ok(c), c
    for c in ({"type": "media_add", "paths": ["/etc/passwd"]}, {"type": "song_import", "paths": []},
              {"type": "input_add", "path": "/x"}, {"type": "remote", "renew_pin": True}, {"type": "osc", "enabled": True},
              {"type": "song_delete", "id": "a"}, {"type": "light_set", "key": "output", "value": {}},
              {"type": "light_set", "key": "groups", "value": []}, {}):
        assert not remote_cmd_ok(c), c


def test_five_wrong_pins_lock_the_address_out_for_a_minute():
    g = PinGuard()
    assert g.check("a", "123456", "123456", now=0)
    for _ in range(5):
        assert not g.check("a", "000000", "123456", now=1)
    assert not g.check("a", "123456", "123456", now=30)               # locked, even with the right PIN
    assert g.check("b", "123456", "123456", now=30)                   # other devices are not affected
    assert g.check("a", "123456", "123456", now=62)
