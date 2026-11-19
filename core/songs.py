"""Song files. One JSON file per song in library/songs/.

Lyrics are typed as plain text:
    [Verse 1]
    first line
    second line
                      <- blank line = new slide
    third line
"""
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# PL_LIBRARY points the app at another library folder (used for testing).
LIBRARY = Path(os.environ.get("PL_LIBRARY") or ROOT / "library")
SONG_DIR = LIBRARY / "songs"
REF_DIR = LIBRARY / "refs"

SAMPLES = [
    ("Amazing Grace", "John Newton (public domain)", """[Verse 1]
Amazing grace! How sweet the sound
That saved a wretch like me!

I once was lost, but now am found;
Was blind, but now I see.

[Verse 2]
'Twas grace that taught my heart to fear,
And grace my fears relieved;

How precious did that grace appear
The hour I first believed.

[Verse 3]
Through many dangers, toils and snares,
I have already come;

'Tis grace hath brought me safe thus far,
And grace will lead me home.

[Verse 4]
When we've been there ten thousand years,
Bright shining as the sun,

We've no less days to sing God's praise
Than when we'd first begun.
"""),
    ("Holy, Holy, Holy", "Reginald Heber (public domain)", """[Verse 1]
Holy, holy, holy! Lord God Almighty!
Early in the morning our song shall rise to Thee;

Holy, holy, holy, merciful and mighty!
God in three Persons, blessed Trinity!

[Verse 2]
Holy, holy, holy! All the saints adore Thee,
Casting down their golden crowns around the glassy sea;

Cherubim and seraphim falling down before Thee,
Who wert, and art, and evermore shalt be.

[Verse 3]
Holy, holy, holy! Lord God Almighty!
All Thy works shall praise Thy name, in earth, and sky, and sea;

Holy, holy, holy; merciful and mighty!
God in three Persons, blessed Trinity!
"""),
]


def parse_text(text):
    """Lyrics text -> [{'name': section, 'slides': [text, ...]}]."""
    sections, buf = [], []

    def flush():
        if buf:
            if not sections:
                sections.append({"name": "Slides", "slides": []})
            sections[-1]["slides"].append("\n".join(buf))
            buf.clear()

    for line in text.splitlines():
        s = line.strip()
        m = re.fullmatch(r"\[(.+)\]", s)
        if m:
            flush()
            sections.append({"name": m.group(1).strip(), "slides": []})
        elif not s:
            flush()
        else:
            buf.append(s)
    flush()
    return [s for s in sections if s["slides"]]


def flat(song):
    """All slides of a song in order: [{'section': name, 'text': str}]."""
    return [{"section": sec["name"], "text": t}
            for sec in parse_text(song["text"]) for t in sec["slides"]]


def slugify(title, taken=()):
    base = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-") or "song"
    slug, n = base, 2
    while slug in taken:
        slug, n = f"{base}-{n}", n + 1
    return slug


def save(song):
    SONG_DIR.mkdir(parents=True, exist_ok=True)
    (SONG_DIR / f"{song['id']}.json").write_text(json.dumps(song, indent=2))


def load_all():
    SONG_DIR.mkdir(parents=True, exist_ok=True)
    REF_DIR.mkdir(parents=True, exist_ok=True)
    songs = {}
    for p in sorted(SONG_DIR.glob("*.json")):
        s = json.loads(p.read_text())
        songs[s["id"]] = s
    if not songs:
        for title, artist, text in SAMPLES:
            s = {"id": slugify(title, songs), "title": title, "artist": artist,
                 "text": text, "cues": [], "ref": None}
            songs[s["id"]] = s
            save(s)
    return songs


def load_setlist():
    p = SONG_DIR.parent / "setlist.json"
    return json.loads(p.read_text()) if p.exists() else []


def save_setlist(ids):
    (SONG_DIR.parent / "setlist.json").write_text(json.dumps(ids, indent=2))


def delete_ref(song_id):
    for ext in (".wav", ".npz"):
        (REF_DIR / f"{song_id}{ext}").unlink(missing_ok=True)


def delete(song_id):
    (SONG_DIR / f"{song_id}.json").unlink(missing_ok=True)
    delete_ref(song_id)


def public(song):
    """The view of a song that the UI gets."""
    i, sections = 0, []
    for sec in parse_text(song["text"]):
        slides = []
        for t in sec["slides"]:
            slides.append({"i": i, "text": t})
            i += 1
        sections.append({"name": sec["name"], "slides": slides})
    return {"id": song["id"], "title": song["title"], "artist": song.get("artist", ""),
            "text": song["text"], "sections": sections, "n_slides": i,
            "learned": bool(song.get("ref")),
            "duration": (song.get("ref") or {}).get("duration"),
            "cues": song.get("cues", [])}
