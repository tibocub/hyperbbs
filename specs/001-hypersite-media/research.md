# Research: Media in Hypersites

Every decision below was checked against the real code or the installed OpenTUI 0.4.2 engine on the
development machine (Principle IV). Audio probes were silent: volume 0, or a mixer with no speakers.

---

## R1 — One node type per media kind

**Decision**: Three node types — `AudioNode`, `VideoNode`, `ImageNode`.

**Rationale**: Every existing HyperMD node is its own type (`ButtonNode`, `MarqueeNode`…), and page
styles select by type name. Separate types let an author style audio differently from images, with
no new styling mechanism.

**Alternatives rejected**: A single `MediaNode` with a `kind` field — breaks the existing convention,
and styling would need a new kind of selector.

---

## R2 — Images are lifted out of paragraphs

**Decision**: HyperMD splits a paragraph at each direct image child:
`Paragraph("a ", img, " b")` → `Paragraph("a ")`, `ImageNode`, `Paragraph(" b")`, dropping empty
paragraphs. Node lists are flattened wherever they are built. Images nested deeper (inside a link or
emphasis) stay inline, and HyperBBS renders them as `[image: caption]`.

**Rationale**: Verified in the code. Markdown places images inside paragraphs; HyperBBS flattens a
paragraph's children into one line of text; and `inline-text.js` renders nothing for an unknown
inline node. Left alone, an image would still vanish — exactly the bug being fixed.

**Alternatives rejected**:
- Render images inline as text only — nothing to press Download on.
- Leave images in place and teach the paragraph renderer to mount blocks inside a line of text —
  a much deeper change to how text is drawn.

---

## R3 — Pause, seek and length: a second, silent decoder engine

**Decision**: Two engine instances. The **playback engine** plays through the speakers. A **decoder
engine** runs its mixer without speakers, turning a file into raw sound. From that:

- **Length** is counted while decoding. Decoding stops when the decoder engine reports the sound
  finished (its active-sound count reaches zero), pulling 0.1 s at a time.
- **Pause, resume and seek** play a clip rebuilt from the decoded sound starting at the wanted point.
- **Position** = the clip's starting point + frames the playback engine has mixed since it began.
  Valid because only one sound plays at a time.

**Rationale — six silent probes**:

| Probe | Result |
|---|---|
| Formats | WAV, MP3, FLAC load (from bytes and from a file path). OGG, Opus, M4A/AAC refused. |
| Engine API | Play, stop, loop, volume, pan. **No** pause, seek, position or length. |
| Silent decoding | Works with speakers never opened. 358× (WAV), 490× (MP3), 637× (FLAC) real time on 30-second files — a 4-minute song in about 0.5 s. |
| Rebuilt clip | A clip built from the halfway point of decoded WAV, MP3 and FLAC loads again. |
| Two engines together | 32 s of MP3 decoded while the playback engine ran; the playback clock advanced 0.60 s over 0.60 s of real time — no interference. |
| End of sound | For a 2.00 s file with a full second of silence in the middle, the engine reported the end at 2.10 s. A silence-based check would have wrongly stopped at 0.50 s. |

Notes carried into the design:
- MP3 length reads a few hundredths of a second long, because MP3 files contain built-in padding.
- Stopping a sound that already ended returns engine code −4. That is normal, not a failure.
- Reading in 0.1 s steps bounds the length error to the 0.1 s allowed by SC-004.

**Alternatives rejected**:
- **A decoding library** (MP3/FLAC decoders) — a new dependency duplicating what the engine does.
- **Detecting the end by silence** — cuts songs short at their first quiet passage; disproved above.
- **Estimating position from a timer** — drifts, and knows nothing about pauses; the engine's own
  mixed-frame counter is exact.

---

## R4 — "Open in web browser" without HyperBBS touching the web

**Decision**: `src/media/open-browser.js` accepts only `http:` and `https:` addresses, checked with the
built-in URL parser, and hands them to the operating system's launcher **as an argument list, never
through a shell**:

| OS | Launcher |
|---|---|
| Windows | `rundll32 url.dll,FileProtocolHandler <address>` |
| macOS | `open <address>` |
| Linux | `xdg-open <address>` |

It runs only when the viewer presses the button, with the full address already on screen. If the
launcher is missing or fails, the box says no browser could be opened and keeps the address visible.
Tests inject a fake launcher, so no browser ever opens during testing.

**Rationale**: Satisfies the owner's decision — HyperBBS makes no request itself; the viewer's own
browser does. Avoiding a shell matters on Windows especially, where `cmd /c start` treats `&` in an
address as a command separator, a quiet injection risk from a hostile page.

**Alternatives rejected**:
- `cmd /c start "" <address>` — shell parsing of attacker-controlled text.
- An npm package for opening URLs — a new dependency for about ten lines.
- Launching on focus, or without showing the address — a misleading caption could disguise the
  destination.

---

## R5 — Plain links rely on terminal hyperlinks

**Decision**: This feature adds **no click handling to links inside text**. HyperBBS keeps attaching
the address to link text, which OpenTUI renders as a terminal hyperlink; terminals that support them
(Windows Terminal, iTerm2, kitty, GNOME-based terminals, and others) let the viewer open the link
directly. Separately, entering a web address in the address bar shows the web box instead of the
current "failed to load file" error.

**Rationale**:
- Verified: link text today carries its address (`inline-text.js` attaches `link: { url }`), and
  **nothing in HyperBBS reacts to link clicks at all**. OpenTUI offers no link-click hook.
- Verified: OpenTUI declares a terminal `hyperlinks` capability, and its native library contains the
  terminal-hyperlink escape sequence (6 occurrences in `opentui.dll`). So opening is done by the
  terminal, and HyperBBS makes no request — FR-022 and SC-009 hold.
- Verified: `shell.navigate()` treats anything that isn't `hyper://` as a local file path, so a web
  address currently fails as an unreadable file. Its own comment names it as the single place link
  and address handling should go through.

**Residual uncertainty**: the escape sequences being present in the native library is strong
evidence, not proof, that link text is emitted as a hyperlink at runtime. A task confirms it with the
test renderer's span capture. If it does not hold, clickable links become a separate feature rather
than being quietly squeezed into this one.

**Verified (T068, 2026-09-13)**: link text **is** drawn carrying its address.
`test/brittle/media/hyperlinks.js` mounts `Read [the site](https://example.com/about) for more.`
and finds a link id on every cell of "the site" that resolves (`linkGetUrl`) to exactly
`https://example.com/about`, while the text around it carries none.

- `captureSpans()` **can't** show this: it masks each cell's attributes to the low 8 style bits, and
  OpenTUI keeps the link id above them. The test reads the raw cell attributes from
  `renderer.currentRenderBuffer` instead. The first attempt through `captureSpans()` wrongly looked
  like "no links".
- What stays unobservable headlessly: whether a given terminal shows the link as clickable. OpenTUI
  detects the terminal's `hyperlinks` capability natively and writes the hyperlink sequence only
  where it's supported. That is the terminal's side, as decided above.
- No follow-up needed: plain links are not moved to Out of Scope.

**Alternatives rejected**: Hit-testing mouse clicks against text runs to find which link was clicked —
real, separate work (it would also cover `hyper://` navigation) and not needed for this feature's
guarantees.

---

## R6 — Memory: compact storage, a cap, and a reduced mode

**Decision**:
- Decoded sound is stored as **16-bit** samples: about 192 KB per second, half the engine's float
  output. A 4-minute song takes about 46 MB.
- **Decode cap: 5 minutes** (about 58 MB of decoded sound). First planned as 10 minutes; lowered after
  measuring (see below). Decoding yields to the interface between steps, so the page stays responsive.
- **Longer files use reduced mode**: the original file plays directly, with play/stop, elapsed time and
  volume, but no total length and no seeking. The player says so.
- Rebuilt clips replace the previous one in the playback engine, which unloads it.

**Rationale**: FR-013 and SC-008 require that a very long file can't exhaust memory or freeze the page,
with defined reduced behaviour instead of a crash. The cap keeps the worst case bounded and
predictable.

**Alternatives rejected**:
- **No cap** — an hour-long file would need about 700 MB.
- **Decoding in windows on demand** — lower memory, but audible gaps at window edges and much more
  complexity. A reasonable later improvement.

**Verified (T047, 2026-09-13)**: a sine-wave WAV (48 kHz stereo 16-bit) built in memory, loaded
through `src/media/audio-engine.js`, played at volume 0 and sought five times, sampling
`process.memoryUsage()` every 10 ms. Audio device present.

| File | Cap | WAV bytes | Load time | Peak `rss` | Peak `arrayBuffers` |
|------|-----|-----------|-----------|------------|---------------------|
| 9.5 min (570 s) | 10 min | 104 MB | 1.2–2.2 s | **658 MB** (624 MB on a re-run) | 418 MB |
| 4.75 min (285 s) | 5 min | 52 MB | 0.44 s | **342 MB** | 219 MB |

- The 10-minute cap is over the ~400 MB budget, so the default is now **5 minutes**.
- Peak `arrayBuffers` during loading is about **4× the file's size**: the file itself, the decoded
  16-bit sound, and transient decode buffers. Most of that is released once loading ends.
- After disposing the player and engine and running garbage collection, one file-sized buffer was
  still counted. That was the measuring script's own `Int16Array` view of the WAV, not the engine: a
  disposed player drops both its decoded sound and its source bytes (`dispose()` in
  `src/media/audio-engine.js`), and a normal-mode player never keeps the source bytes at all.
- Possible later improvement: decode without holding the whole file and the whole decoded sound at the
  same time (see "Decoding in windows on demand" above).

---

## R7 — What can actually be retrieved in this feature

**Decision**: Only **local** addresses (relative, absolute, Windows drive paths) are retrieved and
played or downloaded. `swarmfs://` shows "not available yet". So do `hyper://`, `hypergraph://`,
`hyperdrive://` and `hyperblobs://` — valid P2P addresses whose media retrieval isn't built yet. Other
schemes show "unsupported address type".

**Rationale**: SwarmFS isn't a library yet. hypergraph stores content as text, so binary media inside a
graph needs either an encoding or a content reference resolved to a backend — both separate work. Local
files are how pages are developed today, and they exercise every player behaviour end to end.

**Alternatives rejected**: Base64 media stored inside graph content — possible, but inflates size by a
third and doesn't fit the external-content-references design that is the long-term plan.

---

## R8 — Address rules and settings quirks

**Decisions**:
- **Windows drive paths are recognised before schemes.** `C:\music\a.mp3` otherwise parses as an address
  with the scheme `c`.
- **`src` is never converted to a number.** Verified: HyperMD's `parseAttributes` turns any
  number-looking setting into a number, so `src=12345` would become `12345`. Media reads `src` from the
  raw attributes.
- **A media directive without `src` still produces a node** carrying `error: 'missing-src'`. Verified:
  other leaf directives return nothing when a required setting is missing, which would make media vanish.

---

## R9 — Page scripts cannot observe media

**Decision**: Media widgets never call `reconciler.emit()`, and updates from scripts aimed at a media
element are ignored.

**Rationale**: Verified in the code: the button widget forwards presses through `reconciler.emit()`, and
the reconciler re-emits them per element id — which is how page scripts receive `on('press')`. Copying
that pattern into the player would let a remote page learn when a viewer plays, pauses or downloads.
FR-021 forbids it, and Principle III is non-negotiable.

---

## R10 — Cleanup when the page changes

**Decision**: The reconciler keeps a list of mounted media widgets and gains a `dispose()` that stops
sound and releases decoded audio. `shell._mountDoc()` calls it before mounting a new page, and
`shell.destroy()` calls it on exit.

**Rationale**: Verified: `_clearViewport()` only removes child renderables; nothing stops anything they
started. The marquee avoids leaks by animating only while mounted, but a sound playing in the engine
outlives its widget. OpenTUI renderables do have `destroy`/`onRemove` hooks, but relying on removal
implicitly triggering them is unverified — an explicit `dispose()` is certain, and testable.

---

## R11 — Downloads

**Decision**: Save to `HYPERBBS_DOWNLOADS` if set, otherwise the user's `Downloads` folder. Use the
address's file name, or the caption plus an extension from the declared type. On a clash, try
`name (1).ext`, `name (2).ext`… writing with exclusive-create, so an existing file is never overwritten,
even if two downloads race.

**Rationale**: FR-020's no-overwrite rule must hold even under a race, which checking-then-writing does
not guarantee. The environment variable makes tests hermetic.

---

## R12 — Testing without sound, a terminal, or a browser

**Decision**:
- **Widgets**: OpenTUI's exported `@opentui/core/testing` renderer — headless frames
  (`captureCharFrame`), simulated keys and mouse. Verified exported in `package.json`.
- **Audio**: decoder-engine tests need no device. Tests that need a real playback device check for one
  and skip cleanly when absent. The "no audio output" path is tested by injecting an engine that fails
  to start.
- **Fixtures**: tiny committed samples (a few KB) in `test/fixtures/media/` — WAV, MP3, FLAC, OGG, plus a
  file with a silent middle and a non-audio file with an audio extension. Committed rather than
  generated, so tests don't need ffmpeg.
- **No network**: a test replaces `http.request`, `https.request`, `net.connect` and `fetch` with
  functions that record and throw, then exercises every web-address path (SC-009).
- **Portability**: a test reads the portable files and fails on any `@opentui/core` import.
