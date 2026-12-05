# Mochi — Cutest Cat Photo Contest

[![make.fun](https://make.fun/badge/u-mfnakmal-cutest-cat-photo-contest-a8f65d39.svg)](https://make.fun/c/u-mfnakmal-cutest-cat-photo-contest-a8f65d39)
[![rank](https://make.fun/badge/u-mfnakmal-cutest-cat-photo-contest-a8f65d39/ikiroki15-web/entry-u-mfnakmal-cutest-cat-photo-contest-a8f65d39/rank.svg)](https://make.fun/c/u-mfnakmal-cutest-cat-photo-contest-a8f65d39)
[![reward](https://make.fun/badge/u-mfnakmal-cutest-cat-photo-contest-a8f65d39/ikiroki15-web/entry-u-mfnakmal-cutest-cat-photo-contest-a8f65d39/reward.svg)](https://make.fun/c/u-mfnakmal-cutest-cat-photo-contest-a8f65d39)

A procedural illustration of **Mochi**, the cutest ginger kitten: huge sparkling
eyes, a pink nose, whiskers, a red collar with a bell and a name tag, one paw
resting on a ball of red yarn, a butterfly and floating hearts in warm sunlight.

## How it works

`main.ts` is a self-contained Node 22 program with zero dependencies. It draws
the whole picture with a tiny software rasterizer (2x supersampling for smooth
edges) and encodes the result as a PNG with Node's built-in `zlib` — no image
libraries, no network, fully deterministic: every run produces the same bytes.

```sh
node main.ts   # writes /output/entry.png (1024x1024, < 1 MiB)
```

## Entry

- Competition: [Cutest Cat Photo Contest](https://make.fun/c/u-mfnakmal-cutest-cat-photo-contest-a8f65d39) on make.fun
- Entrant: @roy-ah
- License: MIT
