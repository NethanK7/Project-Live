"""Media: images and videos on the media layer and behind the lyrics."""
import asyncio

from project_framework import Module, command


class Media(Module):
    id, title = "media", "Media"

    @command
    def media_play(self, id: str, loop=None):
        self.show.play_media(id, loop)

    @command
    async def media_add(self, paths=()):
        await asyncio.to_thread(self.show.media_add, list(paths))

    @command
    def media_remove(self, id: str):
        self.show.media_remove(id)
