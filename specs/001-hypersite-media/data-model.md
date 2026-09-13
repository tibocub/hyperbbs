# Data Model: Media in Hypersites

Nothing here is stored in hypergraph. There are two kinds of data: **document nodes** produced by
HyperMD when a page is read, and **viewer state** held in memory by HyperBBS while the page is open.

---

## 1. Document nodes (HyperMD → HyperBBS)

Three new node types, one per kind. Separate types — rather than one node with a `kind` field —
match every other HyperMD node, and let page styles target each kind (`"AudioNode": {…}`).

| Type | Produced by |
|---|---|
| `AudioNode` | `::audio[caption]{src=…}` |
| `VideoNode` | `::video[caption]{src=…}` |
| `ImageNode` | `::image[caption]{src=…}`, `::img[caption]{src=…}`, and `![alt](src)` |

Shape: a normal HyperDOM node `{ type, id, props, children, _tuiRef }`, with `children` always empty.

### props

| Field | Type | Meaning | Rule |
|---|---|---|---|
| `src` | string \| null | The address, exactly as written | **Always kept as text.** HyperMD normally turns number-looking settings into numbers; `src` is exempt, so `src=12345` stays `"12345"`. `null` when absent. |
| `label` | string \| null | The caption | From `[caption]`, or `alt` for markdown images. |
| `title` | string \| null | Markdown image title | Only from `![alt](src "title")`. |
| `type` | string \| null | Declared file type, e.g. `audio/mpeg` | A hint only. Never decides playability. |
| `origin` | `'directive'` \| `'markdown-image'` | How the node was written | For messages and tests. |
| `error` | `'missing-src'` \| null | A problem found while reading | A node with no address is still produced, so the viewer sees a notice (FR-007). Other leaf directives drop themselves when a required setting is missing; media deliberately does not. |
| `id`, style settings | as today | Unchanged behaviour | |

### Where images end up

Markdown puts images *inside* paragraphs, and HyperBBS flattens paragraph contents into a single line
of text — so an image left there would vanish. HyperMD therefore **lifts each image out of its
paragraph**:

```text
Paragraph("before ", Image, " after")
    →  Paragraph("before ")  ImageNode  Paragraph(" after")
```

Empty paragraphs left behind are dropped. Anywhere a node list is built, nested lists are flattened
so a lifted image sits beside its neighbours.

An image nested deeper — for example inside a link — stays inline. HyperBBS renders it as the text
`[image: caption]`, so it still never vanishes.

---

## 2. Address classification (portable)

Every media address is classified before anything is shown. Pure function, no I/O.

| Class | Matches | What the viewer gets |
|---|---|---|
| `missing` | `src` null or empty | Notice (FR-007) |
| `local` | Relative path, absolute path, or a Windows drive path like `C:\music\a.mp3` | Loaded and shown normally |
| `web` | `http:` or `https:` | Web box with Open in web browser (FR-022) |
| `swarmfs` | `swarmfs:` | "Not available yet" (FR-018) |
| `p2p-later` | `hyper:`, `hypergraph:`, `hyperdrive:`, `hyperblobs:` | "Not available yet" — valid P2P addresses HyperBBS cannot retrieve media from in this feature |
| `unsupported` | Any other scheme | Notice naming the scheme (FR-017) |

**Ordering matters**: Windows drive paths are checked *before* schemes. Otherwise `C:\music\a.mp3`
would read as an address with the scheme `c`.

Output: `{ class, scheme, address, display }`, where `display` is the full address for the viewer.

---

## 3. Media loading result (portable)

`createMediaLoader(baseFilePath)` returns an async function turning an address into bytes:

| Outcome | Returned |
|---|---|
| Success (`local` only in this feature) | `{ ok: true, bytes: Uint8Array, name: string }` |
| Anything else | `{ ok: false, reason: 'missing' \| 'web' \| 'swarmfs' \| 'p2p-later' \| 'unsupported' \| 'not-found' \| 'read-failed', detail }` |

It never throws and never contacts the network. `web` is returned *without* any request being made.

---

## 4. Audio player (viewer state, in memory)

### Fields

| Field | Meaning |
|---|---|
| `state` | See transitions below |
| `positionFrames` | Current position, in frames at 48,000 per second |
| `lengthFrames` | Exact length, known once decoding finishes; `null` in reduced mode |
| `volume` | 0.0–1.0, per player, default 1.0 |
| `pcm` | Decoded sound as 16-bit stereo samples, ~192 KB per second |
| `reduced` | `true` when the file was longer than the decode cap |
| `startOffsetFrames`, `mixedAtStart` | Where the current playback began, used to compute position |

### States

| State | Shows | Controls |
|---|---|---|
| `loading` | "Loading…" | Inactive |
| `ready` | `>` and `0:00 / length` | Play, seek, volume |
| `playing` | `\|\|`, moving `O`, elapsed time | Pause, seek, volume |
| `paused` | `>`, `O` stays put | Play, seek, volume |
| `ended` | `>`, back at start | Play, seek, volume |
| `reduced` | Like playing/ready, with "long file — seeking unavailable", no total length | Play, stop, volume |
| `no-output` | "No audio output available" + Download | Download |
| `unplayable` | Becomes a download box: "Can't be played here" | Download |
| `failed` | Short error for this element only | Download if bytes are held |

### Transitions

```text
          load ok, decoded              play
loading ───────────────────▶ ready ───────────▶ playing ──── pause ───▶ paused
   │                           ▲                  │  ▲                    │
   │ engine refuses bytes      │ reached end      │  └──────── play ──────┘
   ├──────────▶ unplayable     └──── ended ◀──────┘
   │ longer than decode cap
   ├──────────▶ reduced
   │ no audio device
   ├──────────▶ no-output
   │ read error
   └──────────▶ failed

any state ── page changes or HyperBBS closes ──▶ disposed (sound stopped, memory released)
any playing player ── another player starts ──▶ paused
```

### Rules

- **Nothing plays without the viewer** (FR-009). `loading` → `ready`, never `playing`.
- **Playability is decided by the engine accepting the bytes**, never by `type` or file name (FR-012).
- **One sound at a time** (FR-011): the engine keeps a single current player and pauses it when
  another starts.
- **Position** = `startOffsetFrames` + frames the playback engine has mixed since this playback
  started. Valid because only one sound plays at a time.
- **Stopping a sound that already ended** is not an error (engine code −4 is ignored).
- **Decode cap**: 5 minutes (lowered from 10 after measuring peak memory, R6). Longer files use reduced mode (R6).

---

## 5. Saved file

| Field | Meaning |
|---|---|
| `directory` | `HYPERBBS_DOWNLOADS` if set, otherwise the user's `Downloads` folder |
| `name` | From the address's file name, or the caption plus an extension derived from `type` |
| `path` | Final location. If taken, `name (1).ext`, `name (2).ext`, … Written with exclusive-create, so an existing file is never overwritten, even in a race (FR-020) |
