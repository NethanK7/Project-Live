import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from conductor.model.songs import arranged, flat, import_file, parse_text, slugify  # noqa: E402


def test_parse_text_handles_sections_and_implicit_slides():
    secs = parse_text("[Verse 1]\nLine 1\nLine 2\n\nLine 3\n\n[Chorus]\nSing out")
    assert [s["name"] for s in secs] == ["Verse 1", "Chorus"]
    assert secs[0]["slides"] == ["Line 1\nLine 2", "Line 3"]
    assert secs[1]["slides"] == ["Sing out"]

    plain = parse_text("Just one\n\nTwo slides")
    assert plain == [{"name": "Slides", "slides": ["Just one", "Two slides"]}]


def test_arranged_repeats_and_flattens():
    song = {
        "text": "[Verse 1]\nV1\n\n[Chorus]\nC1",
        "arrangement": ["verse 1", "CHORUS", "verse 1", "missing"],
    }
    assert [s["name"] for s in arranged(song)] == ["Verse 1", "Chorus", "Verse 1"]
    assert [x["text"] for x in flat(song)] == ["V1", "C1", "V1"]


def test_slugify_avoids_collisions():
    taken = {"amazing-grace", "amazing-grace-2"}
    assert slugify("Amazing Grace!", taken) == "amazing-grace-3"
    assert slugify("!!!", set()) == "song"


def test_import_txt_and_openlyrics(tmp_path):
    txt = tmp_path / "hymn.txt"
    txt.write_text("Title: Be Thou My Vision\n\n[Verse 1]\nBe thou my vision")
    title, artist, body = import_file(txt)
    assert title == "Be Thou My Vision" and artist == ""
    assert "[Verse 1]" in body

    xml = tmp_path / "song.xml"
    xml.write_text(
        '<?xml version="1.0" encoding="utf-8"?>'
        '<song xmlns="http://openlyrics.info/namespace/2009/song">'
        '<properties><titles><title>How Great</title></titles>'
        '<authors><author>Traditional</author></authors></properties>'
        '<lyrics><verse name="v1"><lines>Line A<br/>Line B</lines></verse>'
        '<verse name="c1"><lines>Chorus line</lines></verse></lyrics></song>'
    )
    title, artist, body = import_file(xml)
    assert title == "How Great" and artist == "Traditional"
    assert "[Verse 1]\nLine A\nLine B" in body and "[Chorus 1]\nChorus line" in body
