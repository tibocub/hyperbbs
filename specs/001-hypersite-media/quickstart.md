# Quickstart & Validation: Media in Hypersites

How to prove the feature works. Each scenario names what it proves and the test that pins it.

## Prerequisites

- Node.js ≥ 26.4.0 and npm.
- `E:\Code\P2P\HyperMD` beside `E:\Code\P2P\HyperBBS` — HyperBBS links it by folder path.
- For the manual check only: speakers or headphones. Automated tests never make sound.

```bash
cd E:\Code\P2P\HyperBBS
npm install
```

## Running

```bash
npm run test:media     # the media suite
npm test               # everything, including existing suites
npm run render -- examples/media.hmd   # manual check of every state
```

Automated tests generate or use tiny committed samples in `test/fixtures/media/`. They play at
volume 0 or through a silent decoder, and never open a real browser — the launcher is replaced in
tests.

---

## Scenario 1 — Pages are read correctly (FR-001–FR-007)

**Pins**: `test/brittle/media/hypermd-media-parse.js`

- `::audio`, `::video`, `::image`, `::img` each produce the right node type with caption, `src`,
  `type`.
- `![alt](src "title")` produces an `ImageNode` and is **lifted out of its paragraph**: text before
  and after survives as separate paragraphs.
- `src=12345` stays the string `"12345"`.
- A media directive without `src` still produces a node with `error: 'missing-src'`.
- A plain `[text](song.mp3)` stays a link.
- Reading a page performs no file access for media addresses.

## Scenario 2 — Addresses are classified correctly

**Pins**: `test/brittle/media/address.js`

`song.mp3`, `./a/b.flac` and `C:\music\a.mp3` → local (the drive letter must not read as a scheme);
`https://…` → web; `swarmfs://…` → swarmfs; `hyper://…` / `hypergraph://…` → not available yet;
`ftp://…` → unsupported; empty → missing.

## Scenario 3 — Playing audio (User Story 1, SC-001–SC-005)

**Pins**: `test/brittle/media/audio-engine.js` (silent), `test/brittle/media/audio-player-widget.js`
(headless renderer)

- WAV, MP3 and FLAC reach `ready` with a length within 0.1 s of the truth (SC-004).
- Nothing plays after loading (FR-009).
- Play → the frame shows `||` and the `O` moves; pause → `>` and position holds; resume continues
  within 0.25 s of the paused point (SC-002).
- Seeking to a point starts within 1 s and within 0.25 s of it (SC-003).
- Volume up/down changes the level and the volume bar.
- At the end the player shows `>` back at start.
- Starting a second player pauses the first (FR-011).
- The bar redraws at least once per second while playing (SC-005).
- A file with a long silent middle is **not** cut short — the length must include the silence.

## Scenario 4 — Nothing vanishes, nothing breaks (User Story 2, SC-006, SC-007)

**Pins**: `test/brittle/media/media-box-widget.js`, plus `examples/media.hmd` manually

One page containing: a video, an image, a markdown image, an OGG file, a `swarmfs://` address, a web
address, an `ftp://` address, a media element without `src`, a file that claims to be audio but
isn't, and an image nested inside a link.

Expected: every one is visible with the wording in `contracts/media-ui.md`; the OGG and the fake audio
become download boxes saying they can't be played; the nested image shows `[image: caption]`; all
other page content renders and responds; zero crashes.

## Scenario 5 — Downloads (User Story 3)

**Pins**: `test/brittle/media/downloads.js`

With `HYPERBBS_DOWNLOADS` pointed at a temporary folder: a download saves a byte-identical file and
reports its path; downloading again produces `name (1).ext` and the first file is untouched; content
that can't be obtained explains why.

## Scenario 6 — HyperBBS never contacts a web server (FR-022, FR-023, SC-009)

**Pins**: `test/brittle/media/no-web-requests.js`, `test/brittle/media/open-browser.js`

With `http.request`, `https.request`, `net.connect` and `fetch` replaced by functions that record and
throw:

- Render a page full of web addresses → zero recorded calls, and the launcher was **not** called.
- Press "Open in web browser" → the launcher receives exactly the full address, still zero network
  calls.
- Enter `https://…` in the address bar → the web box appears instead of a file error; zero calls.
- Make the launcher fail → the box says no browser could be opened and shows the address.
- The launcher refuses anything that isn't `http:` or `https:`, and never runs through a shell.

## Scenario 7 — Leaving a page stops sound (FR-014)

**Pins**: `test/brittle/media/cleanup.js`

Start a (silent) player, then load another page → the engine reports no active sound and the
player's memory is released. The same happens on `destroy()`.

## Scenario 8 — Page scripts can't see media (FR-021)

**Pins**: `test/brittle/media/sandbox-boundary.js`

A page script registers `hypersite.getElementById('song').on('press', …)` and tries to update the
element's text. Pressing play and Download never reaches the script, and the element is unchanged.

## Scenario 9 — Long files and missing audio output (FR-013, FR-015, SC-008)

**Pins**: `test/brittle/media/audio-engine.js`

- A file longer than the 10-minute decode cap enters reduced mode: playable, with no total length or
  seeking, and memory stays bounded.
- With an engine that can't start, the player shows "No audio output available" and a Download
  button.

## Scenario 10 — Portability boundary (Principle V)

**Pins**: `test/brittle/media/portability.js`

HyperMD's source, `src/loader.js`, and `src/media/address.js`, `downloads.js` and `open-browser.js`
contain no `@opentui/core` import.

---

## Definition of done

- [ ] All scenarios pass; full `npm test` green.
- [ ] Every new test was seen failing before its implementation existed.
- [ ] Manual pass over `examples/media.hmd` with real speakers: play, pause, seek, volume, one sound
      at a time, page change stops sound.
- [ ] No new npm dependency in HyperBBS or HyperMD.
- [ ] README updated in the same change: format section, boundary section, Status checklist.
- [ ] HyperMD changes committed in HyperMD on branch `001-hypersite-media`.
