# Media test fixtures

Tiny audio samples for `test/brittle/media/`. Committed so the tests never need ffmpeg.

| File | What it is | How it was made |
|---|---|---|
| `tone.wav` | 0.5 s, 440 Hz sine, 44.1 kHz mono, 16-bit | Written directly by a small Node script (standard 44-byte WAV header + samples) |
| `silent-middle.wav` | 0.5 s tone, then 1.0 s of pure silence, then 0.5 s tone — 2.0 s total | Same script. Proves the length isn't cut short at the silent part |
| `tone.mp3` | `tone.wav` as MP3 | `ffmpeg -i tone.wav tone.mp3` (ffmpeg 8.0.1) |
| `tone.flac` | `tone.wav` as FLAC | `ffmpeg -i tone.wav tone.flac` |
| `tone.ogg` | `tone.wav` as OGG | `ffmpeg -i tone.wav tone.ogg` — the audio engine refuses this format, so it tests the "can't be played here" path |
| `not-audio.mp3` | Plain text with an `.mp3` name | Written directly. Tests that playability is decided by the content, never the file name |

Mono 44.1 kHz keeps the WAV files small; the OpenTUI engine was verified to load that format.
