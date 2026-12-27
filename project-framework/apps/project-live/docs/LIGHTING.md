# Lighting

Project Live has a lighting console built like the ones used in theatres, churches and on tour
(grandMA, ETC Eos, ChamSys, QLC+), and it follows the band: the song's sections call cues, the
effects run in time with the tempo the AI hears, and a step sequencer plays patterns on the beat.

## The Lights page

Two tabs. **Show** is everything while the band plays: the stage (every fixture on the truss throwing
its real beam, moving heads swinging), the song's timeline, the band part by part, and the inspector
for whatever you select. **Setup** is everything before the show: Patch, Outputs, Cues, Sequencer,
Song follow.

## The band, part by part

The lights listen to each part of the band separately: **kick**, **snare**, **hats**, **bass**,
**guitar / keys** and **vocals**. Each has a reaction you choose:

| Reaction | What it does | Default for |
|---|---|---|
| Pump | the fixtures dip between hits and punch on each one | kick |
| Flash | a hit lights them up (optionally in a colour), then falls away | snare (white) |
| Sparkle | random fixtures pop on each hit | hats (off) |
| Breathe | brightness follows the part's level | bass, vocals (off) |
| Move the colours along | each hit shifts the colours one fixture over | guitar / keys |

**On / Off** mutes a part (the lights ignore it), **Fixtures** points it at a group (snare on the
strobes, guitar on the movers), **Amount** sets how much, and **Wild** (on the stage) scales them all
from chilled to wild. Live, the parts are heard from the band's audio as it plays (in about a
twentieth of a second, using under 1% of the computer); while a song's timeline plays in the app,
they come from that song's analysed stems instead, so a speaker in front of the microphone does not
trigger twice. The stems are drawn under the waveform so you can see what each part does.

How it works without an AI model: harmonic / percussive separation and frequency bands for the
analysed songs; live, each part is a frequency band watched for sudden rises, told apart by texture
(a snare is noise with body, a strum is several notes starting together, a sung note is one). It is
an approximation for lighting, not a clean multitrack. Tested on a synthetic band at three tempos:
live it finds every kick, 80–95% of snares, every hat and every guitar strum.

## Song timelines: lighting written from the music and a vibe

The timeline (on the **Show** tab, under the stage) turns a song into a lighting show you can edit:

1. **Pick a song.** Its audio is the recording made when you taught it, or any audio file you choose
   (**Choose audio**).
2. **Analyse.** Project Live finds the tempo and every beat, the energy over time, and the sections:
   intro, verse, build, drop (the big parts, like a chorus), breakdown, outro. They are drawn on the
   waveform with the energy line on top. For a taught song, the band's own section names are used.
3. **Describe the vibe** in plain words, e.g. *"Warm and moody, build slowly, then hit hard on the
   drop"* or *"calm worship, blue and purple, no strobe"*. Under the box it shows what it understood:
   the colours, the mood, how it builds, whether to hit hard, strobe or no strobe, movement or none.
4. **Generate.** One lane per fixture group. Washes and pars get looks that rise through builds and
   pulse on the beat in drops; moving heads sweep and circle; strobe lanes get hits on the bar lines
   of drops. Everything is an ordinary clip you can change.
5. **Edit.** Drag clips to move them, drag their ends to stretch them (they snap to beats), double-click
   a lane to add one, and change colours, level, a ramp (fade from one level to another), the effect and
   its speed. Lanes can point at any group.
6. **Play.** Press Play and the song plays in the window while the lights run with it, or turn on
   **Follow the band**: when the AI recognises the song from its music, the timeline jumps to where the
   band is and stays locked to it, and every effect runs on the song's own beats.

Hits on the timeline obey the same 3-flashes-a-second cap as everything else. The analysis runs on
this Mac; the vibe is read by Project Live itself, so none of it needs the internet.

## How a real lighting system fits together

```
 Project Live (this Mac)
     │  Art-Net or sACN over Ethernet        or       USB
     ▼                                                ▼
 DMX node (network → DMX)                     USB DMX interface (Enttec DMX USB Pro)
     │  DMX cable (3- or 5-pin XLR), one universe = 512 channels
     ▼
 Fixture 1 ──► Fixture 2 ──► Fixture 3 ──► … ──► terminator (120 Ω)
 address 1     address 4     address 7
```

- **DMX** is the cable protocol every stage light understands. One cable carries one **universe**:
  512 channels, each a number 0–255. Fixtures are daisy-chained on that cable.
- Each fixture listens from a **start address** for as many channels as its **DMX mode** uses. A
  4-channel RGBW par at address 1 uses channels 1–4; the next fixture starts at 5.
- **Art-Net** and **sACN** carry many universes of DMX over a normal Ethernet network. A **node**
  turns them back into DMX cables. This is how anything bigger than a few lights is done.
- A **USB DMX interface** is the simplest route for one universe straight from the computer.

## Connecting your rig

1. **Pick a route** for each universe on *Lights › Outputs*:
   - **Art-Net node** (best value; e.g. Enttec ODE, DMXking eDMX, any "Art-Net node"): connect it to
     the same network as the Mac (a switch, or a USB-C Ethernet adapter straight into the node).
     Give the node a fixed IP on the same range as the Mac (e.g. both 192.168.1.x), press
     **Search the network**, then **Use** it, or type its IP. Set the node's port to the Art-Net
     universe shown (net.sub.uni).
   - **sACN** (E1.31): multicast by default, nothing to type; set the same universe on the node.
     Use the priority (0–200) when another desk shares the rig: the higher priority wins.
   - **USB DMX**: plug in an Enttec DMX USB Pro (or a compatible "Pro" widget) and choose it.
2. **Cable** the node's (or interface's) DMX out to the first fixture, then fixture to fixture.
   Put a terminator in the last fixture's DMX out.
3. **Patch** on *Lights › Patch*: add each fixture with its type, universe and start address. The
   address is filled in for you (the next free channels, shown as "Next free address"), a fixture
   never straddles two universes (when one is full the rest start at address 1 of the next), and
   clashes are shown in red. **Copy patch sheet** / **Download CSV** gives you the sheet for the rig crew. Then set the
   same **DMX mode** and **start address** on each fixture's own menu or DIP switches.
4. **Check** with *Outputs › DMX monitor*: it shows the value of every channel being sent.

No hardware yet? Install QLC+, enable an Art-Net input universe, and send to `127.0.0.1`: its
monitor shows exactly what a rig would receive.

### Fixture types

The library has generic types: dimmers, LED pars (RGB, RGBW, RGBA, RGBWA+UV, with or without a
dimmer channel), moving head washes and spots (8- or 16-bit pan/tilt), strobes, UV and fog. For a
specific fixture, open its manual, find the channel table for the DMX mode you will use, and make a
**New type** with the same channels in the same order. Set defaults for channels that must rest at a
value (e.g. a shutter that must be "open" at 255).

## Running the show

| Where | What you do |
|---|---|
| **Show** › stage | Click fixtures on the stage (⇧ to add) or a group. The **programmer** sets intensity, colour (swatches or any colour), position (XY pad, for movers) and the other attributes the selection has, and adds effects. What you set wins until you press **Clear**. **Record** stores the whole stage as a cue. Playbacks have **GO**, **Back**, **Off** and a fader; the masters have Blackout, Flash and Tap tempo. **Arrange** (on the stage) lets you drag fixtures to where they hang. |
| **Setup** › Cues | Cue lists and their cues: name, **fade**, **delay**, **follow** (go on by itself), effects; **Update** merges the programmer into a cue. A list can **chase** on the beat (step every 1, 2, 4… beats). Lists play together: intensity is *highest wins* (scaled by each list's fader), colour and position are *latest wins*, as on a real desk. |
| **Setup** › Sequencer | The tempo comes from the band (the AI), from taps, or is set by hand. The **sequencer** is a drum machine for light: each track flashes (Hit) or colours (Hold) its fixtures on the steps you switch on, in quarter, eighth or sixteenth notes. Patterns: four on the floor, backbeat, off-beats, eighths, gallop, build. |
| **Setup** › Patch | Fixtures, the universe map, groups, fixture types. |
| **Setup** › Outputs | Where each universe goes, node discovery, USB interfaces, the DMX monitor. |
| **Setup** › Song | Which cue of the first list each section (verse, chorus, bridge, other) calls, for every song or one song. How much the music makes the lights breathe, and the default fade. |

The Lyrics page has a **Lights** tab with the song's cues, Blackout, Flash and GO, so you rarely
need to leave the slides. Keys: **G** = GO on the song's list, **T** = tap tempo. The iPad remote
runs looks, GO, Back, Blackout, Flash and tap tempo; OSC: `/pl/look/<cue>`, `/pl/light/go [list]`,
`/pl/light/back <list>`, `/pl/light/tap`, `/pl/light/blackout 0|1`, `/pl/light/flash`.

### How a frame is made (40 times a second)

fixture defaults → cue lists (with their effects) → sequencer → programmer (with its effects) →
music (the brightness breathes with the band) → Flash → Master → Blackout → each fixture's values
encoded for its type (16-bit pan/tilt, white taken from RGB on RGBW fixtures, a virtual dimmer for
fixtures without one) → one 512-channel frame per universe → Art-Net, sACN or USB.

## Safety

Nothing Project Live drives flashes more than **3 times a second** (photosensitive epilepsy guidance:
Ofcom, WCAG 2.3.1): strobe effects, sequencer hits, music hits and the Flash button are all capped,
whatever the tempo. Turning the Lights module off stops sending; DMX nodes then hold the last
frame (no blackout is sent, so another desk can take over).

## Files

The show (patch, groups, fixture types, cue lists, sequencer, outputs) is saved in
`~/Documents/Project Live/lighting.json`. An older show file is upgraded automatically and the
original kept as `lighting.v1.json`. Code: `conductor/modules/lights/` (engine) and
`ui/modules/lights/` (console).
