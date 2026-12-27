"""Cue lists and their playbacks.

A cue is a complete look: the attribute values of the fixtures it uses, its effects, and its timing:
    {"id", "name", "values": {"<fixture id>": {"dim": 1, "r": 1, ...}}, "fx": [...],
     "fade": seconds | None (the show's default), "delay": seconds, "follow": seconds | None}
A cue list is an ordered list of cues with its own playback (GO, BACK, release), a fader that scales
its intensity, and an optional chase: step to the next cue every N beats, in time with the band.

A playback crossfades from whatever it was showing to the new cue, so a GO in the middle of a fade
is always smooth.
"""


def lerp(a, b, p):
    return a + (b - a) * p


def blend(frm, to, p):
    """Crossfade two {fixture: {attr: value}} states. A fixture missing on one side is dark there."""
    out = {}
    for fid in frm.keys() | to.keys():
        a, b = frm.get(fid, {}), to.get(fid, {})
        v = {}
        for k in a.keys() | b.keys():
            if k == "dim":
                v[k] = lerp(a.get(k, 0.0), b.get(k, 0.0), p)
            elif k in a and k in b:
                v[k] = lerp(a[k], b[k], p)
            else:
                v[k] = b.get(k, a.get(k))
        out[fid] = v
    return out


class Playback:
    def __init__(self):
        self.index = None          # the cue on stage (None: released)
        self.frm, self.to = {}, {}
        self.t, self.fade, self.delay = 0.0, 0.0, 0.0
        self.stamp = 0.0           # when it last went: newest wins colour and position
        self.chase_step = None
        self.releasing = False

    @property
    def active(self):
        return self.index is not None or self.releasing

    def progress(self):
        return 1.0 if self.fade <= 0 else min(1.0, max(0.0, (self.t - self.delay) / self.fade))

    def output(self):
        return blend(self.frm, self.to, self.progress())

    def go(self, cue, index, default_fade, now, fade=None):
        self.frm = self.output() if self.active else {}
        self.to = {int(k): dict(v) for k, v in cue["values"].items()}
        self.index, self.releasing, self.t = index, False, 0.0
        # the fade asked for (a chase step), else the cue's own, else the show's default
        self.fade = fade if fade is not None else cue["fade"] if cue.get("fade") is not None else default_fade
        self.delay = cue.get("delay") or 0.0
        self.stamp = now

    def release(self, fade):
        if not self.active:
            return
        self.frm, self.to = self.output(), {}
        self.index, self.releasing, self.t, self.fade, self.delay = None, True, 0.0, fade, 0.0
        self.chase_step = None

    def update(self, dt, cuelist, beats):
        """Advance time. Returns "next" when the list should go to its next cue (follow or chase)."""
        self.t += dt
        if self.releasing and self.progress() >= 1:
            self.releasing, self.frm = False, {}
        if self.index is None:
            return None
        chase = cuelist.get("chase") or {}
        if chase.get("on"):
            step = int(beats // max(1, chase.get("beats", 1)))
            if self.chase_step is None:
                self.chase_step = step
            elif step != self.chase_step:
                self.chase_step = step
                return "next"
            return None
        cues = cuelist["cues"]
        cue = cues[self.index] if self.index < len(cues) else None
        if cue and cue.get("follow") is not None and self.t >= self.delay + self.fade + cue["follow"]:
            return "next"
        return None
