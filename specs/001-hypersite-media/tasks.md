---

description: "Task list for 001-hypersite-media"
---

# Tasks: Media in Hypersites

**Input**: Design documents from `/specs/001-hypersite-media/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: A `brittle` test is the default for every behaviour change (constitution Principle VI),
written first. **Every test task is followed by its own "verify it fails" task.** A test never seen
failing proves nothing — this has already bitten these projects twice.

**Organization**: Grouped by user story so each can be built and checked on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished work)
- **[Story]**: US1 audio player · US2 nothing vanishes · US3 downloads
- Paths are relative to `E:\Code\P2P\HyperBBS` unless they start with `E:\Code\P2P\HyperMD`

## Rules for every task

- **Every shell command starts with `cd <absolute path> || exit 1`.** Several repos are in play, and
  a command run in the wrong folder has already done damage in this project.
- **Tests never make sound**: play at volume 0, or decode through the silent mixer. Tests needing a
  real playback device skip cleanly when there is none.
- **Tests never open a real browser**: the launcher is always injected.
- **No new npm dependency**, in HyperBBS or HyperMD.
- **Portable files never import `@opentui/core`**: all of HyperMD, `src/loader.js`,
  `src/media/address.js`, `src/media/downloads.js`, `src/media/open-browser.js`.
- Spec-kit scripts on Windows need `PYTHONIOENCODING=utf-8`.

---

## Phase 1: Setup

- [X] T001 Create branch `001-hypersite-media` in HyperMD: `cd /e/Code/P2P/HyperMD || exit 1`, confirm `git status --porcelain` is empty, then `git checkout -b 001-hypersite-media`
- [X] T002 Confirm HyperBBS is on `001-hypersite-media` with a clean tree, then run `npm test` from `E:\Code\P2P\HyperBBS` and record that the baseline passes, so later failures are clearly attributable
- [X] T003 Find the working command for running a brittle test that imports `@opentui/core`, which requires `--experimental-ffi`: write a throwaway test importing `Audio`, try `NODE_OPTIONS=--experimental-ffi brittle-node <file>`, and if Node refuses that flag in `NODE_OPTIONS`, try invoking brittle's runner through `node --experimental-ffi`. Record the working form in the Notes section of this file
- [X] T004 [P] Create tiny committed fixtures in `test/fixtures/media/` (a few KB each): `tone.wav` (0.5 s, 440 Hz, 48 kHz stereo 16-bit), `silent-middle.wav` (0.5 s tone, 1.0 s silence, 0.5 s tone), `tone.mp3`, `tone.flac`, `tone.ogg` (each converted once from `tone.wav` with ffmpeg), and `not-audio.mp3` (plain text bytes with an `.mp3` name). Add `test/fixtures/media/README.md` stating exactly how each was made
- [X] T005 Add a `test:media` script to `package.json` that lists each `test/brittle/media/*.js` file **explicitly** (Windows shells don't expand globs), using the command form found in T003, and chain it into `test`

---

## Phase 2: Foundational — blocks every user story

**Purpose**: HyperMD produces media nodes; addresses are classified; local bytes can be loaded; the
engine can tell whether bytes are playable; and HyperBBS mounts every media node visibly instead of
silently skipping it.

### HyperMD media nodes

- [X] T006 [P] Write failing test `test/brittle/media/hypermd-media-parse.js` covering `contracts/hypermd-media-nodes.md`: `::audio`, `::video`, `::image`, `::img` produce `AudioNode`, `VideoNode`, `ImageNode`, `ImageNode`; props `src`, `label`, `type`, `origin` ("directive" or "markdown-image"), `title`; `src=12345` stays the string `"12345"`; a media directive without `src` yields a node with `error: 'missing-src'`; `![alt](src "title")` yields an `ImageNode` **lifted out of its paragraph**, with text before and after kept as separate paragraphs and empty paragraphs dropped; an image inside a link stays an inline `ImageNode`; `[text](song.mp3)` stays a `Link`
- [X] T007 Run T006's test and confirm it fails for the expected reasons (unknown node types, images dropped). Record the output
- [X] T008 In `E:\Code\P2P\HyperMD\src\nodes.js` add `AUDIO_NODE = 'AudioNode'`, `VIDEO_NODE = 'VideoNode'`, `IMAGE_NODE = 'ImageNode'`; add `audio`, `video`, `image`, `img` to `DIRECTIVE_MAP`; remove the duplicated leaf-directive block already in that map; export the three constants from `E:\Code\P2P\HyperMD\src\index.js`
- [X] T009 In `E:\Code\P2P\HyperMD\src\transformer.js`: handle media leaf directives by reading `src` from the **raw** `node.attributes` as a string (never through `parseAttributes`' number coercion), caption from `extractTextContent`, `error: 'missing-src'` when absent, `origin: 'directive'`; add `case 'image'` producing an `ImageNode` with `origin: 'markdown-image'`; make `transformParagraph` split a paragraph at each direct image child; flatten nested arrays in both `transform()` and `transformChildren()`
- [X] T010 Re-run T006's test until it passes, then run the full HyperBBS `npm test` to confirm existing suites (notably `test/brittle/sandbox/resolver.js`) are unaffected
- [X] T011 Commit the HyperMD changes on HyperMD's `001-hypersite-media` branch

### Address classification

- [X] T012 [P] Write failing test `test/brittle/media/address.js` for `classifyAddress(src)` using the table in `data-model.md` §2: `song.mp3`, `./a/b.flac`, `C:\music\a.mp3` → `local` (**a drive letter must not read as a scheme**); `https://…`, `http://…` → `web`; `swarmfs://…` → `swarmfs`; `hyper:`, `hypergraph:`, `hyperdrive:`, `hyperblobs:` → `p2p-later`; `ftp://…` → `unsupported` with `scheme: 'ftp'`; `null` and `''` → `missing`. Result shape `{ class, scheme, address, display }`, with `display` the full address
- [X] T013 Confirm T012's test fails (module missing)
- [X] T014 Implement `src/media/address.js` exporting `classifyAddress` — pure, no I/O, no OpenTUI; check Windows drive paths before parsing a scheme
- [X] T015 Confirm T012's test passes

### Loading local bytes

- [X] T016 [P] Write failing test `test/brittle/media/media-loader.js` for `createMediaLoader(baseFilePath)`: relative and absolute local fixture paths return `{ ok: true, bytes, name }` with byte-identical content; a missing file returns `{ ok: false, reason: 'not-found' }`; `web`, `swarmfs`, `p2p-later`, `unsupported` and `missing` return their reason **without touching the filesystem or network**; it never throws
- [X] T017 Confirm T016's test fails
- [X] T018 Add `createMediaLoader` to `src/loader.js`, built on `classifyAddress`, with no OpenTUI import
- [X] T019 Confirm T016's test passes

### Can these bytes be played?

- [X] T020 [P] Write failing test `test/brittle/media/audio-engine.js` (first part) for `createAudioEngine({ createAudio })`: `probe(bytes)` returns `{ playable: true }` for `tone.wav`, `tone.mp3`, `tone.flac` and `{ playable: false }` for `tone.ogg` and `not-audio.mp3`; never throws; an injected `createAudio` that fails to start the playback engine yields `{ noOutput: true }`. Uses only the silent decoder
- [X] T021 Confirm T020's test fails
- [X] T022 Implement the skeleton of `src/media/audio-engine.js`: a lazily created decoder engine (`Audio.create({ autoStart: false, sampleRate: 48000, playbackChannels: 2 })` then `startMixer()`), a lazily created playback engine (`autoStart: true`), an injectable `createAudio` factory, and `probe()`; treat engine code −4 from `stopVoice` as normal
- [X] T023 Confirm T020's test passes

### Mounting media nodes visibly

- [X] T024 [P] Write failing test `test/brittle/media/portability.js`: every `.js` file under `E:\Code\P2P\HyperMD\src\`, plus `src/loader.js`, `src/media/address.js`, `src/media/downloads.js` and `src/media/open-browser.js`, exists and contains no `@opentui/core` import. A missing file counts as a failure
- [X] T025 Confirm T024's test fails (downloads and open-browser don't exist yet — it will pass after US2 and US3)
- [X] T026 [P] Write failing test `test/brittle/media/mount.js` using `createTestRenderer` from `@opentui/core/testing`: a page containing `::audio`, `::video`, `::image` and a markdown image, mounted through `Reconciler`, shows every caption in `captureCharFrame()`; `Reconciler.prototype.dispose` exists and calls `disposeMedia()` on every mounted media widget; no media mount calls `reconciler.emit`
- [X] T027 Confirm T026's test fails (media nodes are silently skipped today)
- [X] T028 Map `AudioNode`, `VideoNode`, `ImageNode` to `{ custom: 'media' }` in `src/node-map.js`; register a `media` mounter in `src/reconciler.js` pointing at `mountMedia` exported by `src/custom-renderables/media-box.js` (initially: caption plus the classified address); make the reconciler keep a list of media widgets and add `dispose()`
- [X] T029 Confirm T026's test passes
- [X] T030 [P] Create test helper `test/brittle/media/helpers-network.js` exporting `guardNetwork(t)`: replaces `http.request`, `https.request`, `net.connect` and `globalThis.fetch` with functions that record their arguments and throw, restores them in `t.teardown`, and returns the recorded calls

**Checkpoint**: every media node appears on screen, and the pieces each story builds on exist.

---

## Phase 3: User Story 1 — Listen to audio (Priority: P1) 🎯 MVP

**Goal**: A playable audio file gets the owner's text-drawn player: `>` / `||`, a `-` bar with an `O`,
elapsed and total time, seeking, and a vertical volume bar.

**Independent test**: open a page with one audio directive pointing at `tone.mp3`; play, pause, resume,
seek, change volume.

### Tests and implementation — engine

- [X] T031 [P] [US1] Extend `test/brittle/media/audio-engine.js`: `load(bytes)` decodes through the silent decoder in 0.1 s steps (4,800 frames), **stopping when the decoder reports no active sound — never on silence**; `lengthFrames` is within 0.1 s of the truth for `tone.wav`, `tone.mp3`, `tone.flac`; `silent-middle.wav` measures about 2.0 s, **not** 0.5 s; decoded sound is kept as an `Int16Array`; decoding yields between steps; with an injected `decodeCapSeconds` smaller than the file, the player is `reduced: true` and keeps no decoded sound; `play()` / `pause()` / resume continue within 0.25 s of the paused point, with position = start offset + the playback engine's `framesMixed` delta; `seek(seconds)` lands within 0.25 s; `setVolume(v)` accepts 0.0–1.0; starting a second player pauses the first; reaching the end sets state `ended`. Playback cases use volume 0 and skip when no device exists
- [X] T032 [US1] Confirm T031's new cases fail
- [X] T033 [US1] Implement in `src/media/audio-engine.js`: decoding, a single current player, pause/resume/seek by rebuilding a WAV clip from the `Int16Array` at the wanted offset and loading it into the playback engine (unloading the previous clip), volume, end detection, the 10-minute default decode cap, and reduced mode that plays the original bytes directly with play/stop, elapsed time and volume only
- [X] T034 [US1] Confirm T031's cases pass

### Tests and implementation — player widget

- [X] T035 [P] [US1] Write failing test `test/brittle/media/audio-player-widget.js` with `createTestRenderer` and a mock engine giving deterministic positions, checking the wording in `contracts/media-ui.md` §1: `Loading…` with inactive controls; then `>`, `O` at the start and `0:00 / 0:30`; Space shows `||`; the `O` moves and the time redraws at least once per second; ← / → seek 5 s; ↓ / ↑ change volume by 10% and redraw the volume bar; clicking a point on the bar seeks there proportionally; clicking `▮` opens the vertical volume bar; at the end, `>` back at the start; reduced mode shows `long file — seeking unavailable` and no total length; no output shows `No audio output available` and `[ Download ]`; **nothing plays before the viewer acts**; the widget never calls `reconciler.emit`
- [X] T036 [US1] Confirm T035's test fails
- [X] T037 [US1] Implement `src/custom-renderables/audio-player.js`: a focusable box, per-frame redraw via `live` + `renderBefore` (the marquee's pattern), keyboard and mouse controls, the volume dropdown, and `disposeMedia()`; make `mountMedia` hand local audio that `probe()` reports playable to it
- [X] T038 [US1] Confirm T035's test passes

### Tests and implementation — stopping sound on page change

- [X] T039 [P] [US1] Write failing test `test/brittle/media/cleanup.js`: start a player (volume 0), then mount a different document through the shell's mounting path — the engine reports no active playback sound and the player's decoded audio is released; the same after `destroy()`
- [X] T040 [US1] Confirm T039's test fails (today nothing stops sound)
- [X] T041 [US1] In `src/shell.js`, call `this._reconciler?.dispose()` at the start of `_mountDoc()` and in `destroy()`; make the player's `disposeMedia()` stop its sound, unload clips and drop decoded audio
- [X] T042 [US1] Confirm T039's test passes

### Tests and implementation — page scripts can't see media

- [X] T043 [P] [US1] Write failing test `test/brittle/media/sandbox-boundary.js`: a page with `::audio[Song]{id=song src=…/tone.wav}` and a `:::script` that registers `hypersite.getElementById('song').on('press', …)` and calls `setText` on it; pressing play and Download never reaches the script, and the element's text is unchanged
- [X] T044 [US1] Run T043's test. If it **already passes**, prove it exercises the press path by temporarily making the player call `reconciler.emit('press', node)` and confirming the test then fails; revert, and record both results
- [X] T045 [US1] In `src/patcher.js` (where page-script `setText`/`setData` are actually applied — not `src/sandbox/host.js` as first assumed), ignore text and data updates aimed at `AudioNode`, `VideoNode` or `ImageNode` elements
- [X] T046 [US1] Confirm T043's test passes

### Verification — memory (research R6)

- [X] T047 [US1] Measure peak memory while seeking a near-cap file: in the scratch folder (not committed), build a ~9.5-minute 48 kHz stereo WAV in memory, load it through `src/media/audio-engine.js` silently, seek five times, and record the peak of `process.memoryUsage().rss` and `arrayBuffers`. Write the numbers into `specs/001-hypersite-media/research.md` under R6. If the peak exceeds about 400 MB, lower the default cap, update R6 and `data-model.md`, and re-run T031

**Checkpoint**: audio plays from a page; the MVP is usable.

---

## Phase 4: User Story 2 — Nothing vanishes or breaks the page (Priority: P1)

**Goal**: Every media reference is visible and understandable; HyperBBS never contacts a web server.

**Independent test**: open a page containing every awkward case in `quickstart.md` Scenario 4.

### Tests and implementation — boxes

- [X] T048 [P] [US2] Write failing test `test/brittle/media/media-box-widget.js` with `createTestRenderer`, checking `contracts/media-ui.md` §2: video and image show caption, type and `[ Download ]`; `tone.ogg` and `not-audio.mp3` as audio show `Can't be played here` and `[ Download ]`; `swarmfs://…` and `hyper://…` show `Not available yet` without error styling; `ftp://…` shows `Unsupported address type: ftp`; a missing `src` shows `this media element has no address`; a web address shows the **full address** and `[ Open in web browser ]`; an element failing to load leaves its siblings intact; a page with every case shows every caption (SC-006) and throws nothing (SC-007)
- [X] T049 [US2] Confirm T048's test fails
- [X] T050 [US2] Implement every box state in `src/custom-renderables/media-box.js` per `contracts/media-ui.md`; boxes never call `reconciler.emit`
- [X] T051 [US2] Confirm T048's test passes

### Tests and implementation — opening a web browser

- [X] T052 [P] [US2] Write failing test `test/brittle/media/open-browser.js` for `openInBrowser(url, { spawn, platform })`: refuses anything not `http:` or `https:` (including `javascript:`, `file:`, `hyper:`); on `win32` spawns `rundll32` with `['url.dll,FileProtocolHandler', url]`, on `darwin` `open`, otherwise `xdg-open`; always `shell: false`; an address containing `&` arrives as one unchanged argument; a spawn error or missing launcher returns `{ ok: false, reason: 'no-browser' }`
- [X] T053 [US2] Confirm T052's test fails
- [X] T054 [US2] Implement `src/media/open-browser.js` using only `node:child_process` (injectable `spawn`, detached, stdio ignored, never a shell)
- [X] T055 [US2] Confirm T052's test passes
- [X] T056 [P] [US2] Extend `test/brittle/media/media-box-widget.js`: pressing `[ Open in web browser ]` calls the injected launcher exactly once with the exact full address, and never before the press; a failing launcher shows `Couldn't open a web browser — copy the address above.` while the address stays visible
- [X] T057 [US2] Confirm T056's new cases fail
- [X] T058 [US2] Wire the web box's button to `openInBrowser` in `src/custom-renderables/media-box.js`, with the launcher injectable through the mount context
- [X] T059 [US2] Confirm T056's cases pass

### Tests and implementation — no web requests, address bar

- [X] T060 [P] [US2] Write failing test `test/brittle/media/no-web-requests.js` using `guardNetwork` from T030: rendering a page full of web addresses (media and plain links) records zero network calls and zero launcher calls; pressing Open records exactly one launcher call and zero network calls; `shell.navigate('https://example.com/a.mp3')` shows the web box instead of a file error, with zero network calls (SC-009)
- [X] T061 [US2] Confirm T060's test fails (today `navigate()` treats the address as a file path)
- [X] T062 [US2] In `src/shell.js`, make `navigate()` classify the address first: `hyper://` keeps loading the site, local paths keep loading files, and web, `swarmfs`, `p2p-later` and `unsupported` addresses mount the matching box in the page area
- [X] T063 [US2] Confirm T060's test passes

### Tests and implementation — images nested in text

- [X] T064 [P] [US2] Write failing test `test/brittle/media/inline-image.js`: flattening a paragraph whose link contains an `ImageNode` produces a text chunk reading `[image: caption]`
- [X] T065 [US2] Confirm T064's test fails
- [X] T066 [US2] Add an `IMAGE_NODE` case to `flattenInline` in `src/inline-text.js`
- [X] T067 [US2] Confirm T064's test passes

### Verification — terminal hyperlinks (research R5)

- [X] T068 [US2] Write `test/brittle/media/hyperlinks.js`: mount a paragraph containing `[site](https://example.com)` with `createTestRenderer` and inspect `captureSpans()` for a span carrying the link address. If the span capture exposes it, keep the test as a regression guard
- [X] T069 [US2] Record T068's outcome under R5 in `specs/001-hypersite-media/research.md`. If links are **not** emitted, note clickable plain links as separate follow-up work in the spec's Out of Scope — do **not** add click handling in this feature

**Checkpoint**: nothing vanishes, nothing breaks, and HyperBBS never contacts a web server.

---

## Phase 5: User Story 3 — Save a media file (Priority: P2)

**Goal**: Download saves obtainable content, reports where, and never overwrites.

**Independent test**: press Download on a local file; the saved file is identical and its location is shown.

- [ ] T070 [P] [US3] Write failing test `test/brittle/media/downloads.js` for `saveDownload(bytes, { name, type, caption })` with `HYPERBBS_DOWNLOADS` set to a temporary folder: saves a byte-identical file and returns its path; saving again yields `name (1).ext` and leaves the first untouched; writes with exclusive create, so a file created between checks is not overwritten; takes the name from the address's file name, otherwise the caption plus an extension from `type` (`audio/mpeg` → `.mp3`, `audio/wav` → `.wav`, `audio/flac` → `.flac`, `video/mp4` → `.mp4`, `image/png` → `.png`, `image/jpeg` → `.jpg`, unknown → none); path separators and other unsafe characters are removed from caption-derived names
- [ ] T071 [US3] Confirm T070's test fails
- [ ] T072 [US3] Implement `src/media/downloads.js` using only `node:fs`, `node:os`, `node:path`; default folder is the user's `Downloads` directory
- [ ] T073 [US3] Confirm T070's test passes, and that T024's portability test now passes too
- [ ] T074 [P] [US3] Extend `test/brittle/media/media-box-widget.js` and `test/brittle/media/audio-player-widget.js`: pressing `[ Download ]` on local content calls the injected saver and shows `Saved to <path>`; on `swarmfs` or `p2p-later` content it explains the file is not available yet; web boxes show no Download button
- [ ] T075 [US3] Confirm T074's new cases fail
- [ ] T076 [US3] Wire the Download buttons in `src/custom-renderables/media-box.js` and `src/custom-renderables/audio-player.js` through `createMediaLoader` and `saveDownload`, with the saver injectable
- [ ] T077 [US3] Confirm T074's cases pass

**Checkpoint**: all three stories work.

---

## Phase 6: Polish & Cross-Cutting

- [ ] T078 [P] Create `examples/media.hmd` covering every state from `quickstart.md` Scenario 4, pointing at `test/fixtures/media/`
- [ ] T079 [P] Update `README.md` in the same change: the HyperMD format section (media directives, markdown images, how web addresses behave), the portability boundary section (portable: `src/media/address.js`, `downloads.js`, `open-browser.js`; terminal-specific: `src/media/audio-engine.js`, `src/custom-renderables/audio-player.js`, `media-box.js`), and the Status checklist (audio player and media boxes built; images and video in the terminal still future)
- [ ] T080 [P] Update `E:\Code\P2P\HyperMD\CLAUDE.md`: the three media node types, and that their parsing tests live in `E:\Code\P2P\HyperBBS\test\brittle\media\hypermd-media-parse.js`; commit on HyperMD's branch
- [ ] T081 Run the full `npm test` in `E:\Code\P2P\HyperBBS` — everything green
- [ ] T082 Manual check with speakers: `npm run render -- examples/media.hmd`; play, pause, seek, volume, one sound at a time, page change stops sound. Record the result
- [ ] T083 Confirm no new npm dependency: compare `dependencies` in `package.json` against `master` in HyperBBS and HyperMD
- [ ] T084 Walk `quickstart.md`'s Definition of Done and tick every item, including that each new test was seen failing first
- [ ] T085 Commit HyperBBS's changes on `001-hypersite-media`. Then merge **both** feature branches back to `master` — HyperMD's and HyperBBS's — since HyperBBS depends on HyperMD's new node types

---

## Dependencies & Execution Order

### Phases

- **Phase 1 → Phase 2** — Phase 2 blocks every story.
- **US1 (Phase 3)** and **US2 (Phase 4)** can proceed after Phase 2, but both edit `src/shell.js` (T041, T062) — do those two tasks one after the other.
- **US3 (Phase 5)** wires buttons into the widgets built in US1 and US2, so it comes after them.
- **Phase 6** comes last.

### Within each story

Failing test → confirm it fails → implement → confirm it passes. Never skip the "confirm it fails" step.

### Parallel opportunities

- T004 alongside T001–T003.
- In Phase 2, the test-writing tasks T006, T012, T016, T020, T024, T026 and the helper T030 touch different files and can be written together; their implementations follow their own confirmations.
- In US1, T031, T035, T039 and T043 are different files.
- In US2, T048, T052, T060 and T064 are different files; T056 extends T048's file, so it follows T051.
- T078, T079 and T080 are independent.

---

## Parallel Example: User Story 2

```text
Write together:
  T048  test/brittle/media/media-box-widget.js
  T052  test/brittle/media/open-browser.js
  T060  test/brittle/media/no-web-requests.js
  T064  test/brittle/media/inline-image.js
Then, for each: confirm it fails → implement → confirm it passes.
```

---

## Implementation Strategy

### MVP: Phases 1–3

Setup, the foundation, and the audio player. A page can then show every media element (Phase 2's
mount) and play audio (US1).

### Then

1. **US2** — every awkward case handled, and the no-web-requests guarantee proven.
2. **US3** — downloads.
3. **Polish** — demo page, README, manual check with speakers, merge both branches.

---

## Notes

- **Command for tests importing OpenTUI** (found in T003): plain `brittle-node` **crashes** as soon as OpenTUI native code runs (audio engine, test renderer). In a shell, use `NODE_OPTIONS=--experimental-ffi npx brittle-node <file>`. In `package.json` scripts, which npm runs through `cmd` on Windows where `NAME=value` prefixes do not work, use `node --experimental-ffi node_modules/brittle/brittle-node.js <files>`.
- **Renderer tests must use `rendererTest`** (`test/brittle/media/helpers-renderer.js`). While OpenTUI's
  test renderer exists, an error thrown out of a test is caught by OpenTUI's own process handlers and
  brittle reports `0/0 pass`, exit 0. Found at T040, where the first two "confirm it fails" runs were
  false greens. A "confirm it fails" step only counts if it shows `not ok` **and** a non-zero exit.
- Commit after each logical group. HyperMD changes are committed in HyperMD; HyperBBS changes in
  HyperBBS.
- If a test passes before its implementation exists, stop: the test is not exercising what it claims.
  Fix the test first.
- `swarmfs://` and other P2P addresses stay "not available yet" in this feature. Retrieving them is
  SwarmFS's refactor, not this work.
