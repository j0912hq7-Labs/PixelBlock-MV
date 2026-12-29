<a href="https://j0912hq7-labs.github.io/PixelBlock-MV/en.html"><img src="site/media/banner.png" width="100%" alt="PixelBlock MV. A lighthouse keeper on a tiny island at sunset."></a>

[中文](README.md) · **English** · [한국어](README.ko.md)　　[Watch Lightkeeper ↗](https://j0912hq7-labs.github.io/PixelBlock-MV/en.html#film) · [Download ZIP](https://github.com/j0912hq7-Labs/PixelBlock-MV/archive/refs/heads/main.zip) · [Use your own song](#song)

# PixelBlock MV

**One song, two worlds**　Orbit a lighthouse built from blocks. Cut to a handful of pixels glowing in the keeper’s hand. One lyric timeline drives both scenes, with separate framing for landscape and portrait.

<sub><a href="LICENSE">MIT (author’s work only)</a> · <a href="NOTICE.md">Scope and third-party notices</a></sub>

<a href="https://j0912hq7-labs.github.io/PixelBlock-MV/en.html#film"><img src="site/media/block.webp" width="49%" alt="Voxels · Orbit the island"></a> <a href="https://j0912hq7-labs.github.io/PixelBlock-MV/en.html#film"><img src="site/media/landscape.webp" width="49%" alt="Pixel art · Follow the light"></a>

**A silent, 12-second study.** Six shots give each world six seconds. Pick a shot or pause and switch between 16:9 and 9:16 to compare the two cameras at the same moment.

## Make your first cover

Extract the ZIP and open a terminal in the project folder. The example needs **Node.js 22.12 or newer**. It includes its own tiny alphabet and runs without npm dependencies or audio.

```sh
node scripts/init.mjs work/lightkeeper
```

Open `landscape.png` and `portrait.png` in `work/lightkeeper/exports/`. Pick a fresh directory for each film. The initializer leaves existing projects alone.

## Render both formats

Put **FFmpeg** with `libx264` on PATH and use a browser with WebGL. Run one command at a time. For each render, open the local address printed in the terminal and leave the tab open until the command finishes.

```sh
node scripts/render.mjs work/lightkeeper landscape work/lightkeeper/exports/landscape.mp4
node scripts/render.mjs work/lightkeeper portrait work/lightkeeper/exports/portrait.mp4
```

The output is 30 fps H.264 at 1920×1080 and 1080×1920. The web player uses smaller 720p copies for quick switching.

<a id="song"></a>

## Use your own song

1. **Prepare your materials.** Initialize `work/my-video` and add a recording, lyrics, line timings and a local font you can use. Follow the [audio and captions guide](guides/audio.md) to build `shared/data.json`. This step also needs Python 3.10+, FFprobe and the packages in `requirements.txt`.
2. **Write the board.** Give each lyric a visible action in `shared/show.js`. The starter loops to fit the recording. Replace it with scenes specific to the song. See [storyboard syntax](guides/storyboard.md) and the [scene and motion catalog](guides/library.md).
3. **Watch the cut.** Check both compositions, adjust the artwork in `cover.js` and set clip boundaries in `shorts.js`. Review the captions and movement against the recording at normal speed.

### Check the edit and cut shorts

```sh
node scripts/audit_cam.mjs work/lightkeeper
node scripts/stills.mjs work/lightkeeper landscape work/lightkeeper/qa --t 1,3,5,7,9,11 --cols 3
node scripts/shorts.mjs work/lightkeeper work/lightkeeper/exports/shorts
```

Look in the example’s `qa/` folder for the contact sheet. Run `node --test` separately for engine checks. Camera checks sample the shot, so review the full motion too.

Git ignores `work/` by default. Keep recordings, lyrics, fonts and generated glyphs local until you have checked the terms for each item.

---

The [MIT licence](LICENSE) applies only to original work that j0912hq7-Labs owns and can license separately. Third-party materials retain their original licences and attribution requirements. Music, lyrics and fonts you add keep their own terms. See [scope and third-party notices](NOTICE.md).

[Production skill](SKILL.md) · [References and materials](guides/credits.md) · [More work ↗](https://j0912hq7-labs.github.io/j0912hq7-Labs/en.html)
