# Feature Specification: Media in Hypersites

**Feature Branch**: `001-hypersite-media`

**Created**: 2026-09-13

**Status**: Draft — open questions resolved

**Input**: User description: "Media in hypersites: images, video and audio in HyperMD pages, shown in HyperBBS."

## Why This Exists

A hypersite page cannot contain media today. A standard markdown image `![alt](url)` is silently
dropped, and HyperMD has no audio, video or image directive. So a viewer never sees, hears or can
save any file a hypersite points at.

This feature lets page authors put audio, video and images on a page, and lets viewers play audio
in the terminal and save anything else — while keeping HyperBBS itself strictly peer-to-peer.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Listen to audio on a hypersite (Priority: P1)

A page author writes `::audio[Theme song]{src=...}`. A viewer opening the page sees a small
text-drawn player: the caption, a `>` play control, a progress bar made of `-` characters with an
`O` at the current position, the elapsed time and total length, and a volume control. The viewer
presses play, listens, pauses, jumps to another point, and adjusts the volume.

**Why this priority**: This is the new capability that makes media on hypersites worth having. It
is also the part with the least obvious feasibility, which has now been confirmed.

**Independent Test**: Open a page with one audio directive pointing at a playable file. Play,
pause, resume, seek and change volume, checking each control's visible state and the sound.

**Acceptance Scenarios**:

1. **Given** a page with an audio element pointing at a playable file, **When** the page opens,
   **Then** a player shows the caption, a `>` control, a progress bar with `O` at the start, the
   total length, and a volume control — and **nothing plays** until the viewer acts.
2. **Given** a stopped player, **When** the viewer presses `>`, **Then** sound plays, the control
   becomes `||`, and the `O` and elapsed time advance.
3. **Given** a playing player, **When** the viewer presses `||`, **Then** sound stops; **When** the
   viewer presses `>` again, **Then** it continues from where it paused.
4. **Given** a player, **When** the viewer moves the position along the bar, **Then** playback
   continues from the chosen point.
5. **Given** a player, **When** the viewer changes the volume, **Then** loudness changes and the
   volume control shows the new level.
6. **Given** a sound that reaches its end, **When** it finishes, **Then** the control returns to `>`
   and the player is ready to play again from the start.

---

### User Story 2 - Media never vanishes or breaks the page (Priority: P1)

A page mixes a video, an image, an OGG audio file, a standard markdown image, a `swarmfs://`
address, a web address, and an address with a scheme nobody supports. Every one of them shows up
as something the viewer can see and understand, and the rest of the page works normally.

**Why this priority**: Equal to Story 1. Today images disappear without a trace. A page that
silently loses content, or crashes because one file is odd, is worse than no media support.

**Independent Test**: Open a page containing every awkward case listed above and confirm each is
visible with the right explanation, and that all other page content still renders and responds.

**Acceptance Scenarios**:

1. **Given** a video or image element, **When** the page renders, **Then** a box shows its caption,
   its file type when known, and a Download button.
2. **Given** a standard markdown image `![alt](src)`, **When** the page renders, **Then** it appears
   as an image element using `alt` as its caption, instead of vanishing.
3. **Given** an audio element whose content cannot be played (such as OGG), **When** loading it
   fails, **Then** the element becomes a download box stating it can't be played here.
4. **Given** an address whose scheme HyperBBS does not support, **When** the page renders, **Then**
   the element names the unsupported scheme and the rest of the page is unaffected.
5. **Given** a `swarmfs://` address, **When** the page renders, **Then** the element says the file is
   **not available yet** — shown as a normal state, not as an error.
6. **Given** a media element with no address at all, **When** the page renders, **Then** a visible
   notice appears in its place.
7. **Given** a media element or link with a web address (`https://…`), **When** the page renders,
   **Then** it shows the full web address and an "Open in web browser" action, and HyperBBS itself
   never retrieves it; **When** the viewer chooses that action, **Then** the address opens in their
   own web browser.

---

### User Story 3 - Save a media file (Priority: P2)

A viewer presses Download on any media element whose content HyperBBS can obtain, and gets the file
saved on their computer, with HyperBBS telling them where it went.

**Why this priority**: The fallback that makes Story 2 useful rather than a dead end, but Stories 1
and 2 already deliver visible value without it.

**Independent Test**: Press Download on an obtainable file; confirm the file is saved, is
identical to the original, and its location is shown.

**Acceptance Scenarios**:

1. **Given** a media element whose content can be obtained, **When** the viewer presses Download,
   **Then** the file is saved to a downloads location and the viewer is told where.
2. **Given** a file of the same name already exists there, **When** the viewer downloads, **Then**
   the existing file is not overwritten.
3. **Given** content that cannot currently be obtained, **When** the viewer presses Download,
   **Then** the element explains why instead of failing silently.

Web addresses are never downloaded by HyperBBS; they offer "Open in web browser" instead (Story 2,
scenario 7).

### Edge Cases

- **Two players on one page**: starting one pauses the other — only one thing plays at a time.
- **Very long audio** (an hour-long recording): must not exhaust the computer's memory or freeze
  the page; the viewer gets clearly defined, reduced behaviour instead of a crash.
- **Leaving the page mid-playback**: playback stops and everything held for it is released.
- **Content that claims to be audio but isn't** (mistaken or hostile author): treated as
  unplayable, shown as a download box, no crash.
- **A caption that misrepresents where a web address leads** (mistaken or hostile author): the
  real, full address is always shown before anything opens.
- **No web browser can be opened** (for example, HyperBBS running over SSH): the element says so and
  shows the address so the viewer can copy it.
- **Slow retrieval**: the player shows it is loading, and its controls stay inactive until ready.
- **Retrieval fails part-way**: only that element shows the failure.
- **No audio output available** (no speakers, or no audio device): the player says so and still
  offers Download.
- **Narrow terminal**: the progress bar shrinks but stays usable, down to a minimum width.
- **MP3 length**: MP3 files contain a little built-in silence, so their shown length may run a few
  hundredths of a second long.
- **Asking to stop a sound that already finished**: no error is shown to the viewer.

## Requirements *(mandatory)*

### Functional Requirements

**Writing pages**

- **FR-001**: Page authors MUST be able to embed media with `::audio[caption]{src=…}`,
  `::video[caption]{src=…}` and `::image[caption]{src=…}`. `::img` MUST be accepted as a shorter
  name for `::image`.
- **FR-002**: Standard markdown image syntax `![alt](src)` MUST produce an image element instead of
  being dropped.
- **FR-003**: A media element MAY declare the file's type (e.g. `type=audio/mpeg`). This is a hint
  only and MUST NOT be trusted to decide whether content is actually playable.
- **FR-004**: A media address MUST follow the shared address grammar used across the P2P projects
  (a scheme-qualified address such as `swarmfs://…`, `hyper://…`, `hypergraph://…`), or be a
  reference relative to the current hypersite.
- **FR-005**: An ordinary markdown link MUST remain a link, even when it points at a media file —
  linking never embeds.
- **FR-006**: Reading a page MUST NOT fetch or open any media it references; it only records what
  the page points at.
- **FR-007**: A media element with no address MUST produce a visible notice rather than vanish.

**Playing audio**

- **FR-008**: Audio that can be played MUST appear as a player with: a play/pause control drawn as
  `>` and `||`; a progress bar drawn with `-` characters and an `O` at the current position; the
  elapsed time and total length; a way to move to another position; and a volume control drawn as
  a vertical bar.
- **FR-009**: Playback MUST NOT start without the viewer's action.
- **FR-010**: Resuming after a pause MUST continue from the paused position.
- **FR-011**: Only one media element may play at a time; starting another MUST pause the one
  playing.
- **FR-012**: At least WAV, MP3 and FLAC MUST be playable. Content that cannot be played — including
  OGG, Opus and M4A/AAC, or content that is not audio at all — MUST fall back to a download box
  stating it can't be played here.
- **FR-013**: Playing long audio MUST NOT exhaust memory or freeze the page. When audio is too long
  to support fully, the viewer MUST receive defined reduced behaviour rather than a crash.
- **FR-014**: Leaving a page MUST stop its playback and release everything held for it.
- **FR-015**: When no audio output is available, the player MUST say so and still offer Download.

**Everything else**

- **FR-016**: Video and images MUST appear as a download box showing the caption, the file type
  when known, and a Download button — or, for a web address, the "Open in web browser" action of
  FR-022 instead.
- **FR-017**: An address with an unsupported scheme MUST show a visible notice naming that scheme,
  and the rest of the page MUST render normally.
- **FR-018**: A `swarmfs://` address MUST show a "not available yet" state, visibly distinct from an
  error.
- **FR-019**: A failure in one media element MUST affect only that element.
- **FR-020**: Download MUST save content HyperBBS can obtain to a local downloads location, tell the
  viewer where, and MUST NOT overwrite an existing file.
- **FR-021**: Page scripts MUST NOT gain any ability to control, inspect or retrieve media through
  this feature. The script sandbox's allowed abilities stay exactly as they are.
- **FR-022**: HyperBBS MUST NEVER retrieve, play or download content from a web address
  (`https://`, `http://`) itself. Wherever a web address appears — in a media element or in an
  ordinary link — HyperBBS MUST instead offer to open it in the viewer's own web browser, only when
  the viewer explicitly chooses to, and MUST show the full address before opening it.
- **FR-023**: When no web browser can be opened, the element MUST say so and show the web address so
  the viewer can copy it.

### Key Entities

- **Media element**: something a page points at. Has a kind (audio, video or image), a caption, an
  address, and optionally a declared file type. Lives in the page's document; it is presentation,
  not a new kind of stored data.
- **Player**: the viewer-side state of one audio element — loading, ready, playing, paused, ended,
  unavailable, or failed — along with its position, total length and volume.
- **Saved file**: the result of a Download — the file's contents and where it was saved.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Pressing play on a 4-minute MP3 that is already available starts sound within
  1 second.
- **SC-002**: Resuming after a pause continues within 0.25 seconds of the paused position.
- **SC-003**: Moving to a new position starts playback within 1 second, within 0.25 seconds of the
  chosen point.
- **SC-004**: The shown total length is within 0.1 seconds of the true length for WAV, MP3 and FLAC.
- **SC-005**: The progress bar visibly updates at least once per second while playing.
- **SC-006**: On a test page containing every edge case above, 100% of media references remain
  visible — none vanish — and every other element on the page still renders and responds.
- **SC-007**: Zero crashes across that edge-case test page, including hostile or mismatched content.
- **SC-008**: Opening a page with a 1-hour audio file neither crashes HyperBBS nor makes the rest of
  the page unresponsive.
- **SC-009**: While opening and using any test page, HyperBBS itself makes zero requests to web
  servers. A web address reaches only the viewer's own browser, and only after the viewer chooses.

## Assumptions

- **Media is declarative.** Authors need no script to add media; this is Tier 1 HyperMD.
- **No new stored data shape.** A media element is presentation over what already exists, so it
  respects the four-primitives rule (Principle II). Media held as a hypergraph content reference can
  be pointed at with a `hypergraph://` address.
- **Relative addresses** resolve within the same hypersite. While pages are still loaded from local
  files during development, relative addresses resolve next to the page file, as external scripts
  and styles already do.
- **Whether audio is playable is decided by trying it**, not by trusting the declared type or the
  file name. This is what keeps mistaken or hostile content from breaking the player.
- **No autoplay, one sound at a time, no remembered playback position** across visits.
- **Default downloads location**: a standard downloads folder. Choosing it can come later.
- **"Open in web browser" covers ordinary links too**, not only media elements — the project owner's
  decision applies to "any http content". If that proves too broad, FR-022 is the one place to
  narrow it.
- **Feasibility was verified, not assumed** (Principle IV), silently and on the actual installed
  audio engine: WAV, MP3 and FLAC load, including straight from memory without saving a file first;
  OGG, Opus and M4A/AAC are refused. The engine has no pause, seek, position or length of its own,
  but all four were shown to be buildable from what it does provide — decoding runs hundreds of
  times faster than real time, so a 4-minute song is ready in about half a second. The main cost is
  memory, roughly 90 MB for a decoded 4-minute song, which is why FR-013 and SC-008 exist.
- **`swarmfs://` cannot be retrieved yet**, because SwarmFS is not yet usable as a library. That work
  is tracked separately; this feature only needs the "not available yet" state.

## Out of Scope

- Showing images or playing video inside the terminal.
- Opening media in an external application (such as VLC) straight from cache.
- Retrieving `swarmfs://` content, and the SwarmFS refactor.
- Retrieving or displaying web content inside HyperBBS in any form.
- Letting page scripts control or read media.
- Playlists, repeat, playback speed, or remembering positions between visits.

## Resolved Decisions

- **Q1 — Web addresses.** *Resolved by the project owner: prioritize P2P for everything. HyperBBS
  never retrieves web content itself; it only offers to open web addresses in the viewer's web
  browser.* This is deliberately stricter than allowing a download on click: HyperBBS never talks to
  a web server at all, so no page can come to depend on one (constitution Principle I), yet web
  references are still visible and usable rather than hidden. FR-022, FR-023 and SC-009 carry it.
