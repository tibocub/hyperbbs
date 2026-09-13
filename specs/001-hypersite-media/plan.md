# Implementation Plan: Media in Hypersites

**Branch**: `001-hypersite-media` | **Date**: 2026-09-13 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-hypersite-media/spec.md`

## Summary

Page authors get `::audio`, `::video`, `::image` (and `::img`) directives, and standard markdown
images stop vanishing. HyperMD turns these into three new document node types and never fetches
anything. HyperBBS renders them: a text-drawn audio player for WAV/MP3/FLAC, and boxes for
everything else — download, "not available yet", unsupported scheme, or "Open in web browser".

The central technical finding, verified on the installed engine before planning: OpenTUI's audio
engine has no pause, seek, position or length, but a **second, silent engine** can decode a file to
raw sound hundreds of times faster than real time while the playback engine runs undisturbed. From
the decoded sound we get the exact length, and can restart playback from any point — which gives
pause, resume and seek. Memory is the price, so decoded sound is stored compactly and capped, with a
defined reduced mode for very long files.

HyperBBS never contacts a web server. Web addresses on media offer an "Open in web browser" button
that hands the address to the operating system; plain links rely on the terminal's own hyperlink
support, which OpenTUI's native renderer already emits.

## Technical Context

**Language/Version**: Node.js ≥ 26.4.0, ES modules; OpenTUI requires `--experimental-ffi`.

**Primary Dependencies**: `@opentui/core` 0.4.2 (renderables, `Audio`, and its exported
`@opentui/core/testing` renderer); `hypermd` via `file:../HyperMD`. **No new npm dependency.** Node
built-ins only for new work: `node:child_process`, `node:fs`, `node:os`, `node:path`.

**Storage**: No persistent storage beyond saved downloads. Decoded audio lives in memory only, for
the lifetime of the page.

**Testing**: `brittle` via `brittle-node`, following `test/brittle/helpers.js` conventions. Widget
tests use OpenTUI's `createTestRenderer` (headless: `captureCharFrame`, `mockInput`, `mockMouse`).
HyperMD's parsing is tested from HyperBBS's suite, since HyperMD has no real tests of its own.

**Target Platform**: Terminal on Windows 10+ (primary development machine), Linux and macOS.

**Project Type**: Terminal browser (HyperBBS) plus a portable document-format library (HyperMD),
changed together.

**Performance Goals**: From the spec — play starts ≤ 1 s (SC-001), resume ≤ 0.25 s off (SC-002),
seek ≤ 1 s and ≤ 0.25 s off (SC-003), length ≤ 0.1 s off (SC-004), bar updates ≥ 1/s (SC-005).
Verified headroom: silent decoding runs 358–637× real time (a 4-minute song in about 0.5 s).

**Constraints**:
- HyperBBS makes zero requests to web servers (FR-022, SC-009).
- HyperMD and every portable HyperBBS module stay free of OpenTUI imports (Principle V).
- Page scripts gain no media abilities (FR-021).
- Memory: decoded sound is ~384 KB/s as floats; stored as 16-bit it is ~192 KB/s. Capped (R6).

**Scale/Scope**: One page at a time, a handful of media elements, one sound playing at once.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design.*

### I. P2P-Only, No Central Authority — PASS

HyperBBS itself never retrieves web content. A web address on a media element shows the full
address and an "Open in web browser" button; pressing it hands the address to the operating
system's browser launcher and nothing else (R4). Typing a web address into the address bar shows the
same notice instead of trying to load it as a file, which is what happens today. Plain links inside
text carry their address as terminal hyperlinks, which OpenTUI's native renderer writes — so a
terminal that supports them opens the link itself, again without HyperBBS contacting anything (R5).
SC-009 is enforced by a test that makes every network entry point throw while every web-address
path is exercised.

*Post-design re-check*: PASS. No module in the design imports `http`, `https`, `net` or calls
`fetch`; the only outward action is the browser launcher, triggered only by the viewer.

### II. Four Generic Data Primitives Only (NON-NEGOTIABLE) — PASS

Media nodes are presentation in the parsed document. Nothing new is stored in hypergraph, and no
app-specific model is introduced. A media element can point at hypergraph content through a
`hypergraph://` address, but that uses existing content, not a new shape.

*Post-design re-check*: PASS — `data-model.md` defines document nodes and in-memory viewer state
only.

### III. Sandboxed Script Execution Is Inviolable (NON-NEGOTIABLE) — PASS, with one guard

No sandbox API is added. One leak was found during design and is closed deliberately: existing
widgets such as the button forward presses to page scripts through `reconciler.emit()`. If the media
widgets did the same, a remote page script could observe when a viewer plays or downloads something.
**Media widgets never emit sandbox-visible events**, and text/data updates aimed at a media element's
id are ignored. A test proves a page script cannot observe a play or download press.

*Post-design re-check*: PASS — enforced by `contracts/media-ui.md` §Script boundary and a quickstart
scenario.

### IV. Verify Empirically, Don't Assume API Shapes — PASS

Six silent probes against the installed OpenTUI 0.4.2 engine were run before this plan: which formats
load (WAV/MP3/FLAC yes; OGG/Opus/M4A no); that pause/seek/position/length are absent; that a silent
mixer decodes 358–637× real time; that a clip rebuilt from any position loads; that a playback engine
and a silent decoder run together without clock drift; and how the engine signals that a sound has
finished (R3). Also verified: OpenTUI's testing entry point exists and is exported, and its native
library contains terminal-hyperlink sequences. Results are recorded in `research.md`.

### V. Respect the TUI/Portability Boundary — PASS

| Portable — no OpenTUI import | Terminal-specific |
|---|---|
| HyperMD (all changes) | `src/media/audio-engine.js` |
| `src/media/address.js` | `src/custom-renderables/audio-player.js` |
| `src/media/downloads.js` | `src/custom-renderables/media-box.js` |
| `src/media/open-browser.js` | `src/node-map.js`, `src/reconciler.js`, `src/inline-text.js` |
| `src/loader.js` (media loader added) | `src/shell.js` |

A test fails if any portable file imports `@opentui/core`. README's boundary section is updated in
the same change.

### VI. Regression Test on Change — PASS

Every behaviour change gets a brittle test that fails first: HyperMD parsing, address classification,
downloads, browser launching (with the launcher injected, so no browser opens), the audio engine
(silent), the player and box widgets (headless renderer), cleanup on page change, the sandbox
boundary, and SC-009's no-network guarantee. Tests needing a real audio device skip cleanly when none
exists, and the "no audio output" path is tested by injecting a failing engine.

### Documentation & Specification Hygiene — PLANNED

`README.md`, in the same change: the HyperMD format section (new directives), the portability
boundary section (new files), and the Status checklist.

## Project Structure

### Documentation (this feature)

```text
specs/001-hypersite-media/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   ├── hypermd-media-nodes.md   # What HyperMD produces — the cross-repo contract
│   └── media-ui.md              # What the viewer sees and can do, per state
├── checklists/
│   └── requirements.md
└── tasks.md             # /speckit-tasks output — not created by /speckit-plan
```

### Source Code

```text
E:\Code\P2P\HyperMD\                         # portable document library
├── src/nodes.js          # + AUDIO_NODE, VIDEO_NODE, IMAGE_NODE; DIRECTIVE_MAP audio/video/image/img
│                         #   (also removes the duplicated leaf-directive block already there)
├── src/transformer.js    # media leaf directives; markdown `image`; images lifted out of paragraphs
└── src/index.js          # export the new node types

E:\Code\P2P\HyperBBS\
├── src/media/
│   ├── address.js        # portable: classify an address (local, web, swarmfs, other P2P, unsupported, missing)
│   ├── downloads.js      # portable: save bytes to the downloads folder without overwriting
│   ├── open-browser.js   # portable: hand a web address to the OS browser launcher (no shell)
│   └── audio-engine.js   # terminal-specific: playback engine + silent decoder, one sound at a time
├── src/loader.js         # portable: + createMediaLoader(baseFilePath) returning bytes or a typed reason
├── src/custom-renderables/
│   ├── audio-player.js   # the text-drawn player
│   └── media-box.js      # download / not-available / unsupported / web / missing / no-output boxes
├── src/node-map.js       # map the three new node types to the media mounter
├── src/reconciler.js     # register mounters; add dispose() so page changes stop sound
├── src/inline-text.js    # an image nested inside inline text renders as "[image: caption]"
├── src/shell.js          # web addresses in navigate(); dispose before remount and on destroy
├── test/brittle/media/   # new tests, see quickstart.md
├── test/fixtures/media/  # tiny committed WAV/MP3/FLAC/OGG samples (a few KB each)
├── examples/media.hmd    # demo page covering every state, for manual checks
├── package.json          # + test:media, chained into npm test
└── README.md             # doc-sync: format section, boundary section, Status
```

**Structure Decision**: Changes land in two sibling repos. HyperMD owns *what a page says*; HyperBBS
owns *how it is shown and played*. Portable logic (address rules, downloads, launching, byte loading)
is kept in files with no OpenTUI import, so a future web interface could reuse all of it; only the
engine and widgets are terminal-specific. HyperMD's changes are committed in HyperMD, on a branch of
the same name.

## Complexity Tracking

No constitution violations. One design choice worth recording, because it is not the obvious one:

| Choice | Why needed | Simpler alternative rejected because |
|---|---|---|
| Two audio engines (playback + silent decoder) | The engine has no pause, seek, position or length; decoding silently is the only way to get them from OpenTUI alone | A single engine cannot decode ahead without playing aloud; adding a decoding library would be a new dependency and duplicate what the engine already does |
