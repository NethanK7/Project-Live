"""The library on disk: songs, playlists and media.

    <library>/songs/<id>.json     one file per song
    <library>/refs/<id>.npz|.wav  what the app learned from a recording
    <library>/playlists.json      services / setlists
    <library>/media.json          images and videos (referenced where they are)
    <library>/settings.json, lighting.json, sessions/, logs/

The library lives in ~/Documents/Project Live unless PL_LIBRARY says otherwise.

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
import shutil
import uuid
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = Path(os.environ.get("PL_LIBRARY") or Path.home() / "Documents" / "Project Live")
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


def base():
    """The library folder (follows SONG_DIR, so tests can redirect it)."""
    return SONG_DIR.parent


def write_json(path, obj):
    """Write atomically: a crash never leaves a half-written file."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, indent=2, ensure_ascii=False))
    os.replace(tmp, path)


def read_json(path, default):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def migrate():
    """First run with the new location: copy the old in-repo library across."""
    old = ROOT / "library"
    if os.environ.get("PL_LIBRARY") or LIBRARY.exists() or not (old / "songs").exists():
        return
    shutil.copytree(old, LIBRARY, ignore=shutil.ignore_patterns(".DS_Store", "*.tmp"))


# ---- lyrics --------------------------------------------------------------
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


def arranged(song):
    """Sections in performance order. The arrangement may repeat sections."""
    sections = parse_text(song["text"])
    order = [a.strip().lower() for a in song.get("arrangement") or [] if a.strip()]
    if not order:
        return sections
    by_name = {s["name"].lower(): s for s in sections}
    return [by_name[n] for n in order if n in by_name] or sections


def custom_models():
    """Speech models you trained (CTranslate2 folders in <library>/models), by folder name."""
    d = base() / "models"
    return sorted(p.name for p in d.iterdir() if (p / "model.bin").exists()) if d.is_dir() else []


def flat(song):
    """All slides of a song in performance order: [{'section': name, 'text': str}]."""
    return [{"section": sec["name"], "text": t} for sec in arranged(song) for t in sec["slides"]]


def slugify(title, taken=()):
    base_ = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-") or "song"
    slug, n = base_, 2
    while slug in taken:
        slug, n = f"{base_}-{n}", n + 1
    return slug


def new_song(title, taken, artist="", text="", **extra):
    return {"id": slugify(title, taken), "title": title, "artist": artist, "text": text,
            "arrangement": [], "ccli": "", "key": "", "bpm": "", "cues": [], "ref": None, **extra}


def save(song):
    write_json(SONG_DIR / f"{song['id']}.json", song)


def load_all():
    migrate()
    SONG_DIR.mkdir(parents=True, exist_ok=True)
    REF_DIR.mkdir(parents=True, exist_ok=True)
    songs = {}
    for p in sorted(SONG_DIR.glob("*.json")):
        s = read_json(p, None)
        if s and "id" in s:
            for k, v in (("arrangement", []), ("ccli", ""), ("key", ""), ("bpm", ""), ("cues", []), ("ref", None)):
                s.setdefault(k, v)
            songs[s["id"]] = s
    if not songs:
        for title, artist, text in SAMPLES:
            s = new_song(title, songs, artist, text)
            songs[s["id"]] = s
            save(s)
    return songs


def delete_ref(song_id):
    for ext in (".wav", ".npz"):
        (REF_DIR / f"{song_id}{ext}").unlink(missing_ok=True)


def delete(song_id):
    (SONG_DIR / f"{song_id}.json").unlink(missing_ok=True)
    delete_ref(song_id)


def public(song):
    """The view of a song that the UI gets."""
    i, sections = 0, []
    for sec in arranged(song):
        slides = []
        for t in sec["slides"]:
            slides.append({"i": i, "text": t})
            i += 1
        sections.append({"name": sec["name"], "slides": slides})
    return {"id": song["id"], "title": song["title"], "artist": song.get("artist", ""),
            "ccli": song.get("ccli", ""), "key": song.get("key", ""), "bpm": song.get("bpm", ""),
            "text": song["text"], "arrangement": song.get("arrangement", []),
            "section_names": [s["name"] for s in parse_text(song["text"])],
            "sections": sections, "n_slides": i,
            "learned": bool(song.get("ref")),
            "duration": (song.get("ref") or {}).get("duration"),
            "cues": song.get("cues", [])}


# ---- import ----------------------------------------------------------------
def _lines_text(el):
    """OpenLyrics <lines>: text with <br/> as line breaks, other tags (chords, comments) dropped."""
    out = [el.text or ""]
    for child in el:
        tag = child.tag.split("}")[-1]
        if tag == "br":
            out.append("\n")
        elif tag != "comment":
            out.append(_lines_text(child))
        out.append(child.tail or "")
    return "".join(out)


def import_file(path):
    """A .txt or OpenLyrics .xml file -> (title, artist, text)."""
    path = Path(path)
    raw = path.read_text(encoding="utf-8", errors="replace")
    if path.suffix.lower() in (".xml", ".olyrics") or raw.lstrip().startswith("<?xml"):
        root = ET.fromstring(raw)
        ns = {"o": root.tag.split("}")[0].strip("{")} if root.tag.startswith("{") else {}
        q = (lambda t: f"o:{t}") if ns else (lambda t: t)
        title = root.findtext(f".//{q('title')}", default=path.stem, namespaces=ns).strip()
        artist = ", ".join(a.text.strip() for a in root.findall(f".//{q('author')}", ns) if a.text)
        names = {"v": "Verse", "c": "Chorus", "b": "Bridge", "p": "Pre-Chorus", "e": "Ending", "i": "Intro"}
        parts = []
        for v in root.findall(f".//{q('verse')}", ns):
            n = v.get("name", "v1")
            label = names.get(n[:1].lower(), "Verse") + (f" {n[1:]}" if n[1:].isdigit() else "")
            slides = []
            for lines in v.findall(q("lines"), ns):
                text = _lines_text(lines)
                slides.append("\n".join(l.strip() for l in text.splitlines() if l.strip()))
            parts.append(f"[{label}]\n" + "\n\n".join(s for s in slides if s))
        return title or path.stem, artist, "\n\n".join(parts)
    lines = raw.replace("\r\n", "\n").split("\n")
    title = path.stem
    if lines and lines[0].lower().startswith("title:"):
        title, lines = lines[0][6:].strip() or title, lines[1:]
    return title, "", "\n".join(lines).strip()


# ---- playlists ---------------------------------------------------------------
def load_playlists(song_ids):
    data = read_json(base() / "playlists.json", None)
    if not data:
        old = [i for i in read_json(base() / "setlist.json", []) if i in song_ids]   # older versions
        pid = uuid.uuid4().hex[:8]
        data = {"active": pid, "lists": [{"id": pid, "name": "Sunday Service",
                                          "items": [{"type": "song", "id": i} for i in old]}]}
    return data


def save_playlists(data):
    write_json(base() / "playlists.json", data)


# ---- media ---------------------------------------------------------------------
IMAGE = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".heic", ".bmp"}
VIDEO = {".mp4", ".mov", ".m4v", ".webm"}


def media_kind(path):
    ext = Path(path).suffix.lower()
    return "image" if ext in IMAGE else "video" if ext in VIDEO else None


def load_media():
    return [m for m in read_json(base() / "media.json", []) if Path(m["path"]).exists()]


def save_media(items):
    write_json(base() / "media.json", items)
