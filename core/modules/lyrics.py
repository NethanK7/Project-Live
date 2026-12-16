"""Lyrics: songs, playlists, Preview / Program, layers, theme, messages and timers."""
import asyncio

from .base import Module


class Lyrics(Module):
    id, title = "lyrics", "Lyrics"

    def commands(self):
        s = self.show
        return {
            "go": lambda c: s.go(c["song"], int(c["slide"])),
            "preview": lambda c: s.set_preview(c["song"], int(c["slide"])),
            "take": lambda c: s.take(),
            "step": lambda c: s.step(int(c["delta"])),
            "mode": lambda c: s.set_mode(c["value"]),
            "clear": lambda c: s.clear(c.get("layer", "all")),
            "black": lambda c: s.set_black(c.get("on")),
            "prop": lambda c: s.set_prop(c["key"], c.get("value")),
            "theme": lambda c: s.set_theme(c["key"], c["value"]),
            "message": lambda c: s.set_message(c.get("on"), c.get("text"), bool(c.get("stage"))),
            "stage": lambda c: s.set_stage(c["key"], c.get("value")),
            "timer_add": lambda c: s.timer_add(c.get("name", "Countdown"), int(c.get("seconds", 300))),
            "timer_set": lambda c: s.timer_set(c["id"], c.get("name"), c.get("seconds")),
            "timer": lambda c: s.timer_cmd(c["id"], c["cmd"]),
            "timer_delete": lambda c: s.timer_delete(c["id"]),
            "playlist_new": lambda c: s.playlist_new(c.get("name", "New Playlist")),
            "playlist_rename": lambda c: s.playlist_rename(c["id"], c["name"]),
            "playlist_delete": lambda c: s.playlist_delete(c["id"]),
            "playlist_activate": lambda c: s.playlist_activate(c["id"]),
            "playlist_items": lambda c: s.playlist_items(c["id"], c["items"]),
            "setlist": lambda c: s.set_setlist(c["songs"]),
            "song_save": lambda c: s.save_song(
                c.get("id"), c.get("title", ""), c.get("artist", ""), c.get("text", ""),
                arrangement=c.get("arrangement", []), ccli=c.get("ccli", ""), key=c.get("key", ""), bpm=c.get("bpm", "")),
            "song_import": lambda c: asyncio.to_thread(s.import_songs, c.get("paths", [])),
            "song_delete": lambda c: s.delete_song(c["id"]),
        }


class Media(Module):
    """Images and videos: the media layer and backgrounds."""
    id, title = "media", "Media"

    def commands(self):
        s = self.show
        return {
            "media_play": lambda c: s.play_media(c["id"], c.get("loop")),
            "media_add": lambda c: asyncio.to_thread(s.media_add, c.get("paths", [])),
            "media_remove": lambda c: s.media_remove(c["id"]),
        }
