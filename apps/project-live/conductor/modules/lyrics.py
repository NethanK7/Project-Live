"""Lyrics: songs, playlists, Preview / Program, layers, theme, messages and timers."""
import asyncio

from project_framework import Module, command


class Lyrics(Module):
    id, title = "lyrics", "Lyrics"

    # ---- slides and layers ----
    @command
    def go(self, song: str, slide: int):
        self.show.go(song, slide)

    @command
    def preview(self, song: str, slide: int):
        self.show.set_preview(song, slide)

    @command
    def take(self):
        self.show.take()

    @command
    def step(self, delta: int):
        self.show.step(delta)

    @command
    def mode(self, value: str):
        self.show.set_mode(value)

    @command
    def clear(self, layer: str = "all"):
        self.show.clear(layer)

    @command
    def black(self, on=None):
        self.show.set_black(on)

    @command
    def prop(self, key: str, value=None):
        self.show.set_prop(key, value)

    # ---- look of the words, messages, stage display ----
    @command
    def theme(self, key: str, value):
        self.show.set_theme(key, value)

    @command
    def message(self, on=None, text=None, stage: bool = False):
        self.show.set_message(on, text, stage)

    @command
    def stage(self, key: str, value=None):
        self.show.set_stage(key, value)

    # ---- timers ----
    @command
    def timer_add(self, name: str = "Countdown", seconds: int = 300):
        self.show.timer_add(name, seconds)

    @command
    def timer_set(self, id: str, name=None, seconds=None):
        self.show.timer_set(id, name, seconds)

    @command
    def timer(self, id: str, cmd: str):
        self.show.timer_cmd(id, cmd)

    @command
    def timer_delete(self, id: str):
        self.show.timer_delete(id)

    # ---- playlists ----
    @command
    def playlist_new(self, name: str = "New Playlist"):
        self.show.playlist_new(name)

    @command
    def playlist_rename(self, id: str, name: str):
        self.show.playlist_rename(id, name)

    @command
    def playlist_delete(self, id: str):
        self.show.playlist_delete(id)

    @command
    def playlist_activate(self, id: str):
        self.show.playlist_activate(id)

    @command
    def playlist_items(self, id: str, items: list):
        self.show.playlist_items(id, items)

    @command
    def setlist(self, songs: list):
        self.show.set_setlist(songs)

    # ---- songs ----
    @command
    def song_save(self, id=None, title: str = "", artist: str = "", text: str = "", arrangement=None,
                  ccli: str = "", key: str = "", bpm: str = ""):
        self.show.save_song(id, title, artist, text, arrangement=arrangement or [], ccli=ccli, key=key, bpm=bpm)

    @command
    async def song_import(self, paths=()):
        await asyncio.to_thread(self.show.import_songs, list(paths))

    @command
    def song_delete(self, id: str):
        self.show.delete_song(id)
