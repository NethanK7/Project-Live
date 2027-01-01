"""Lights: a lighting console that follows the song.

    console.py    the console: layers merged every frame, the show file, live controls
    profiles.py   the fixture library          rig.py       patch, addresses, DMX encoding
    playback.py   cue lists and crossfades     fx.py        beat clock, effects, step sequencer
    outputs.py    Art-Net / sACN / USB DMX     dmx.py       the packets themselves
    timeline.py   song timelines: vibe in plain words -> generated lanes of cues, played with the band
    react.py      the lights react to the band part by part: kick, snare, hats, bass, guitar, vocals
"""
import asyncio

from project_framework import Module, command, on
from .console import Lights as Console


class Lights(Module):
    id, title, optional = "lights", "Lights", True

    def __init__(self, app):
        super().__init__(app)
        self.console = Console(self.show, app.publish)

    def state(self):
        return {"lighting": self.console.state()}

    def start(self):
        self.console.start()

    def stop(self):
        # Stops sending DMX; nodes hold the last frame. No blackout is sent, because turning the module
        # off may mean another desk is taking over the rig.
        self.console.stop()

    @on("section")
    def follow_section(self, section, song_id=None):
        self.console.on_section(section, song_id)

    @on("audio")
    def hear(self, block):
        """The band's audio, block by block: the lights react part by part (react.py)."""
        self.console.hear(block)

    # ---- playback (also from the iPad remote, OSC and the HTTP API) ----
    @command("light_look")
    def look(self, name: str):
        self.console.set_look(name)

    @command("light_go")
    def go(self, list=None, cue=None):
        self.console.go(list, cue)

    @command("light_back")
    def back(self, list: str):
        self.console.back(list)

    @command("light_release")
    def release(self, list: str):
        self.console.release(list)

    @command("light_set")
    def set(self, key: str, value=None):
        """master, reactive, fade, follow, listen, blackout, flash, map, song_map, react, eq, quantize"""
        self.console.set(key, value)

    @command("light_launch")
    def launch(self, group=None, cue=None):
        """Session view: launch a look on a group (or every group: a scene), on the next bar.
        No cue: stop the group (no group either: back to the arrangement)."""
        self.console.launch(group or None, cue or None)

    # ---- programmer ----
    @command("light_prog")
    def prog(self, fixtures: list, values: dict):
        self.console.prog([int(i) for i in fixtures], values)

    @command("light_clear")
    def clear(self):
        self.console.prog_clear()

    @command("light_fx")
    def fx(self, fx: dict):
        self.console.prog_fx_add(fx)

    @command("light_fx_remove")
    def fx_remove(self, index: int):
        self.console.prog_fx_remove(index)

    @command("light_record")
    def record(self, list: str, name=None, cue=None):
        self.console.record(list, name, cue)

    @command("light_cues_fill")
    def cues_fill(self, list: str):
        """Light the fixtures a list's cues leave out (added after the looks were recorded)."""
        n = self.console.cues_fill(list)
        self.show.say(f"Lights: {n} fixture settings added to the looks" if n else "Lights: every fixture is already in the looks", "light")

    # ---- cues and lists ----
    @command("light_cue")
    def cue(self, list: str, cue: str, fields: dict):
        self.console.cue_set(list, cue, fields)

    @command("light_cue_delete")
    def cue_delete(self, list: str, cue: str):
        self.console.cue_delete(list, cue)

    @command("light_cue_move")
    def cue_move(self, list: str, cue: str, to: int):
        self.console.cue_move(list, cue, to)

    @command("light_list_new")
    def list_new(self, name: str = ""):
        self.console.list_new(name)

    @command("light_list")
    def list_set(self, list: str, fields: dict):
        self.console.list_set(list, fields)

    @command("light_list_delete")
    def list_delete(self, list: str):
        self.console.list_delete(list)

    # ---- patch ----
    @command("light_patch")
    def patch(self, profile: str, count: int = 1, universe: int = 1, address=None, name=None, group=None):
        self.console.patch_add(profile, count, universe, address, name, group)

    @command("light_fixture")
    def fixture(self, id: int, fields: dict):
        self.console.fixture_set(id, fields)

    @command("light_fixtures_delete")
    def fixtures_delete(self, ids: list):
        self.console.fixtures_delete([int(i) for i in ids])

    @command("light_stage")
    def stage(self, stage):
        """The stage designer: the stage's size, finishes and everything on it."""
        self.console.stage_set(stage)

    @command("light_group")
    def group(self, name: str, fixtures: list, id=None):
        self.console.group_save(id, name, [int(i) for i in fixtures])

    @command("light_group_delete")
    def group_delete(self, id: str):
        self.console.group_delete(id)

    @command("light_profile")
    def profile(self, profile: dict):
        self.console.profile_save(profile)

    @command("light_profile_delete")
    def profile_delete(self, id: str):
        self.console.profile_delete(id)

    # ---- beat and sequencer ----
    @command("light_tempo")
    def tempo(self, source=None, bpm=None):
        self.console.set_tempo(source, bpm)

    @command("light_tap")
    def tap(self):
        self.console.tap()

    @command("light_seq")
    def seq(self, fields: dict):
        self.console.seq_set(fields)

    @command("light_track")
    def track(self, track: dict, index=None):
        self.console.track_save(index, track)

    @command("light_track_delete")
    def track_delete(self, index: int):
        self.console.track_delete(index)

    @command("light_step")
    def step(self, track: int, step: int, on: bool):
        self.console.step(track, step, on)

    # ---- outputs ----
    @command("light_output")
    def output(self, universe: int, output: dict):
        self.console.output_set(universe, output)

    @command("light_output_delete")
    def output_delete(self, universe: int):
        self.console.output_delete(universe)

    @command("light_discover")
    async def discover(self):
        await asyncio.to_thread(self.console.find_nodes)

    @command("light_adopt")
    def adopt(self, uids: list):
        """Patch lights the last scan found (by RDM UID) at their own address, and route their universe."""
        self.console.adopt(uids)

    @command("light_connect")
    def connect(self):
        """Route every patched universe to the Art-Net node that outputs it."""
        self.console.connect()

    @command("light_monitor")
    def monitor(self, universe=None):
        self.console.set_monitor(universe)

    # ---- song timelines ----
    @command("light_tl_open")
    def tl_open(self, song=None):
        self.console.tl_open_song(song)

    @command("light_tl_audio")
    def tl_audio(self, song: str, path: str):
        self.console.tl_audio(song, path)

    @command("light_tl_analyse")
    async def tl_analyse(self, song: str):
        await asyncio.to_thread(self.console.tl_analyse, song)

    @command("light_tl_generate")
    def tl_generate(self, song: str, vibe: str = ""):
        self.console.tl_generate(song, vibe)

    @command("light_tl_clip")
    def tl_clip(self, song: str, lane: str, clip: dict):
        self.console.tl_clip(song, lane, clip)

    @command("light_tl_clip_delete")
    def tl_clip_delete(self, song: str, lane: str, clip: str):
        self.console.tl_clip_delete(song, lane, clip)

    @command("light_tl_lane")
    def tl_lane(self, song: str, fields: dict, lane=None):
        self.console.tl_lane(song, lane, fields)

    @command("light_tl_auto")
    def tl_auto(self, song: str, lane: str, param: str, points: list):
        """An automation curve on a lane: [[seconds, value 0..1, bend], ...]; [] removes it."""
        self.console.tl_auto(song, lane, param, points)

    @command("light_tl_lane_delete")
    def tl_lane_delete(self, song: str, lane: str):
        self.console.tl_lane_delete(song, lane)

    @command("light_tl_play")
    def tl_play(self, song: str, at: float = 0.0, playing: bool = True):
        self.console.tl_play(song, at, playing)


    @command("light_tl_delete")
    def tl_delete(self, song: str):
        self.console.tl_delete(song)
