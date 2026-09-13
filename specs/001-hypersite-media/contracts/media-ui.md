# Contract: What the Viewer Sees and Can Do

The user-facing contract for HyperBBS media widgets. Layouts are illustrative — exact spacing adapts
to terminal width — but the symbols, wording and controls are the contract.

---

## 1. Audio player

Owner's design: `>` play, `||` pause, a bar of `-` with an `O` at the current position, elapsed and
total time, and a vertical volume bar.

```text
╭ Theme song ───────────────────────────────────────╮
│  >   O------------------------------   0:00 / 3:12  ▮ │
╰───────────────────────────────────────────────────╯

╭ Theme song ───────────────────────────────────────╮
│  ||  ---------O---------------------   0:48 / 3:12  ▮ │
╰───────────────────────────────────────────────────╯
```

The `▮` opens the volume control, a vertical bar dropping down from it:

```text
  █  100%
  █
  █
  ▒
  ▒   0%
```

### Controls

| Action | Keyboard (player focused) | Mouse |
|---|---|---|
| Play / pause | Space or Enter | Click `>` / `\|\|` |
| Seek back / forward 5 s | ← / → | Click a point on the bar |
| Volume down / up 10% | ↓ / ↑ | Click `▮`, then a level |
| Move to next element | Tab (existing) | — |

### States

| State | What it looks like |
|---|---|
| Loading | `Loading…` in place of the bar; controls inactive |
| Ready | `>`, `O` at start, `0:00 / length` |
| Playing | `\|\|`, `O` moving, elapsed time counting |
| Paused | `>`, `O` where it stopped |
| Ended | `>`, `O` back at start |
| Long file (reduced) | `>` / `\|\|`, elapsed time, no total length, and `long file — seeking unavailable` |
| No audio output | `No audio output available` and a `[ Download ]` button |

## 2. Boxes

### Download box — video, images, and audio that can't be played

```text
╭ Trailer ───────────────────────╮
│  video/mp4        [ Download ] │
╰────────────────────────────────╯
```

Audio the engine refused adds `Can't be played here`. After a download:
`Saved to C:\Users\…\Downloads\trailer (1).mp4`.

### Not available yet — `swarmfs://` and other P2P addresses

```text
╭ Theme song ──────────────────────────────────╮
│  swarmfs://9f2ca1b3…   Not available yet     │
╰──────────────────────────────────────────────╯
```

Deliberately calm styling. This is a normal state, not an error.

### Web address

```text
╭ Podcast episode ──────────────────────────────────────────╮
│  https://example.com/episodes/42.mp3                      │
│                                     [ Open in web browser ] │
╰───────────────────────────────────────────────────────────╯
```

- The **full address is always shown**, whatever the caption says.
- Nothing happens until the viewer presses the button.
- If no browser can be opened:
  `Couldn't open a web browser — copy the address above.`

### Unsupported address

```text
│  ftp://files.example/a.mp3   Unsupported address type: ftp │
```

### Missing address

```text
│  Theme song — this media element has no address │
```

## 3. Web addresses elsewhere

- **Address bar**: entering `https://…` shows the same web box in the page area, instead of trying to
  open it as a file.
- **Plain links in text**: rendered as terminal hyperlinks. Terminals that support them let the
  viewer open the link directly; HyperBBS takes no part and makes no request.

## 4. Behaviour guarantees

1. **No autoplay.** Sound starts only from the viewer.
2. **One sound at a time.** Starting a player pauses the one playing.
3. **Leaving the page stops sound** and releases its memory.
4. **One broken element never affects another.**
5. **HyperBBS makes zero requests to web servers.**

## 5. Script boundary

Page scripts **cannot** see or control media:

- Media widgets never forward presses, plays, pauses, seeks, volume changes or downloads to page
  scripts.
- `hypersite.getElementById(id)` on a media element gives nothing that controls or reveals it; text
  or data updates aimed at it are ignored.
- No media method is added to the script API.

This closes a real leak: existing widgets such as the button do forward presses to scripts, and
copying that pattern would let a remote page learn what a viewer plays or downloads.
