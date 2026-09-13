# Contract: HyperMD Media Nodes

**Between**: HyperMD (produces) and HyperBBS or any other renderer (consumes).
**Version**: 1

This is the part of the feature that crosses the repo boundary. A future web renderer, or a
static-site tool, should be able to implement media from this page alone.

---

## 1. What authors write

```md
::audio[Theme song]{src=swarmfs://9f2ca1b3 type=audio/mpeg}
::video[Trailer]{src=clips/trailer.mp4}
::image[Site logo]{src=logo.png}
::img[Site logo]{src=logo.png}

![A photo of the sea](photos/sea.jpg "Taken in 2024")
```

- `[…]` is the caption. `{…}` holds settings.
- `src` is required. `type` and `id` are optional. Style settings work as for any other node.
- `::img` is exactly `::image`.
- A plain link `[text](address)` is still a link. **Linking never embeds.**

## 2. What HyperMD produces

| Written | Node type |
|---|---|
| `::audio` | `AudioNode` |
| `::video` | `VideoNode` |
| `::image`, `::img`, `![alt](src)` | `ImageNode` |

```js
{
  type: 'AudioNode',
  id: null,
  props: {
    src: 'swarmfs://9f2ca1b3',   // always a string, or null
    label: 'Theme song',         // caption, or null
    title: null,                 // markdown image title, or null
    type: 'audio/mpeg',          // declared type hint, or null
    origin: 'directive',         // or 'markdown-image'
    error: null                  // or 'missing-src'
  },
  children: [],
  _tuiRef: null
}
```

Constants are exported: `AUDIO_NODE`, `VIDEO_NODE`, `IMAGE_NODE`, also available on `NodeTypes`.

## 3. Guarantees

1. **HyperMD never fetches, opens or checks anything a media node points at.** Reading a page has no
   side effects.
2. **`src` is never converted to a number**, unlike other settings.
3. **A media element never silently disappears.** Missing `src` still yields a node, with
   `error: 'missing-src'`.
4. **Images are lifted out of paragraphs** so they appear as block nodes:
   `Paragraph("a ", img, " b")` → `Paragraph("a ")`, `ImageNode`, `Paragraph(" b")`. Empty paragraphs
   left over are dropped.
5. **An image nested deeper** — inside a link, emphasis, or another inline element — stays an inline
   `ImageNode`. Renderers must show something for it; they must not drop it.
6. **`type` is a hint.** Renderers decide playability themselves.
7. **Unknown media settings** are carried in `props` unchanged, as for other directives.

## 4. What renderers must do

- Treat all three types as media and render **every** one visibly — including `error` and
  unsupported addresses.
- Interpret `src` using the shared address grammar (hypergraph
  `specs/001-external-content-refs/contracts/address-grammar.md`), plus relative references.
- Never fetch web addresses automatically. HyperBBS's rule is stricter still: it never fetches them
  at all (see `media-ui.md`).

## 5. Compatibility

Additive. Existing node types, directives and styles are unchanged. A renderer that predates this
contract sees node types it does not know; HyperBBS's current behaviour is to skip unknown types
silently, which is why HyperMD's and HyperBBS's changes for this feature ship together.
