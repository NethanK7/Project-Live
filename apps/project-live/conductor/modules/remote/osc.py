"""OSC remote control (UDP), for Bitfocus Companion, Stream Deck, TouchOSC,
QLab, lighting desks... Off by default; turned on in Settings.

    /pl/next   /pl/prev   /pl/take   /pl/black
    /pl/clear/all|slide|media|props|messages
    /pl/mode/manual|assist|auto
    /pl/slide <n>                 go to slide n (1-based) of the current song
    /pl/look/<Name>               lighting look, e.g. /pl/look/Warm
    /pl/listen/start|stop
    /pl/message/show|hide
    /pl/timer/<id>/start|pause|reset
"""
import socket
import struct
import threading


def _string(data, i):
    end = data.index(b"\0", i)
    s = data[i:end].decode("utf-8", "replace")
    return s, (end + 4) & ~3


def parse(data):
    """One OSC message -> (address, [args]). Bundles are not supported."""
    address, i = _string(data, 0)
    if i >= len(data):
        return address, []
    tags, i = _string(data, i)
    args = []
    for t in tags.lstrip(","):
        if t == "i":
            args.append(struct.unpack(">i", data[i:i + 4])[0]); i += 4
        elif t == "f":
            args.append(struct.unpack(">f", data[i:i + 4])[0]); i += 4
        elif t == "s":
            s, i = _string(data, i); args.append(s)
        elif t in "TF":
            args.append(t == "T")
    return address, args


def message(address, *args):
    """Build an OSC message (used by the tests and handy for scripts)."""
    def pad(b):
        return b + b"\0" * (4 - len(b) % 4)
    tags, body = ",", b""
    for a in args:
        if isinstance(a, int):
            tags += "i"; body += struct.pack(">i", a)
        elif isinstance(a, float):
            tags += "f"; body += struct.pack(">f", a)
        else:
            tags += "s"; body += pad(str(a).encode())
    return pad(address.encode()) + pad(tags.encode()) + body


def to_command(address, args, show):
    """OSC address -> the same command the app's own buttons send."""
    p = [x for x in address.split("/") if x]
    if len(p) < 2 or p[0] != "pl":
        return None
    a = p[1]
    if a in ("next", "prev"):
        return {"type": "step", "delta": 1 if a == "next" else -1}
    if a == "take":
        return {"type": "take"}
    if a == "black":
        return {"type": "black"}
    if a == "clear" and len(p) > 2:
        return {"type": "clear", "layer": p[2]}
    if a == "mode" and len(p) > 2:
        return {"type": "mode", "value": p[2]}
    if a == "slide" and args and show.live["song"]:
        return {"type": "go", "song": show.live["song"], "slide": int(args[0]) - 1}
    if a == "look" and len(p) > 2:
        return {"type": "light_look", "name": p[2]}
    if a == "light" and len(p) > 2:            # /pl/light/go [list] · back <list> · tap · blackout <0|1> · flash
        if p[2] == "go":
            return {"type": "light_go", **({"list": str(args[0])} if args else {})}
        if p[2] == "back" and args:
            return {"type": "light_back", "list": str(args[0])}
        if p[2] == "tap":
            return {"type": "light_tap"}
        if p[2] in ("blackout", "flash"):
            return {"type": "light_set", "key": p[2], "value": bool(args[0]) if args else True}
    if a == "listen" and len(p) > 2:
        return {"type": "listen_start" if p[2] == "start" else "audio_stop"}
    if a == "message" and len(p) > 2:
        return {"type": "message", "on": p[2] == "show"}
    if a == "timer" and len(p) > 3:
        return {"type": "timer", "id": p[2], "cmd": p[3]}
    return None


class OscServer:
    def __init__(self, show, dispatch):
        self.show, self.dispatch = show, dispatch      # dispatch(command dict), thread-safe
        self.sock = self.thread = None
        self.port = None

    def apply(self, enabled, port):
        """Start, stop or move the listener to match the settings."""
        if enabled and self.sock and port == self.port:
            return
        self.stop()
        if not enabled:
            return
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            s.bind(("0.0.0.0", port))
            s.settimeout(0.5)
        except OSError as e:
            self.show.say(f"OSC: cannot listen on port {port} ({e.strerror or e})", "warn")
            return
        self.sock, self.port = s, port
        self.thread = threading.Thread(target=self._run, args=(s,), daemon=True)
        self.thread.start()
        self.show.say(f"OSC remote control on UDP port {port}")

    def stop(self):
        s, self.sock = self.sock, None
        if s:
            s.close()
        if self.thread:
            self.thread.join(timeout=2)
            self.thread = None

    def _run(self, s):
        while self.sock is s:
            try:
                data, _ = s.recvfrom(4096)
            except socket.timeout:
                continue
            except OSError:
                return
            try:
                cmd = to_command(*parse(data), self.show)
            except (ValueError, struct.error, IndexError):
                continue
            if cmd:
                self.dispatch(cmd)
