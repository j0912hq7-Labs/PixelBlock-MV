# Audio, lyrics and pixel fonts

The Python tools prepare the data for one video. Use audio and lyrics you have permission to edit and render. Run the commands from the PixelBlock MV repository root.

## Local setup

Use Python 3.10 or newer, FFmpeg and FFprobe, and the two Python packages in `requirements.txt`. Install Node.js 22.12 or newer to create and render a project.

```powershell
python -m pip install -r requirements.txt
```

For an offline install, use an existing local wheel directory.

```powershell
python -m pip install --no-index --find-links '<local wheel directory>' -r requirements.txt
```

The scripts find FFmpeg and FFprobe on `PATH` or through `PIXELBLOCK_FFMPEG` and `PIXELBLOCK_FFPROBE`. If you keep those tools in a relative directory such as `./tools`, resolve the actual executable paths before setting the variables. The example uses the Windows executables.

```powershell
$env:PIXELBLOCK_FFMPEG = (Resolve-Path './tools/ffmpeg.exe').Path
$env:PIXELBLOCK_FFPROBE = (Resolve-Path './tools/ffprobe.exe').Path
```

Create a fresh work directory with the renderer library and example show. Then place your source files in `sources/` and create `fonts/` if you keep a font in the project.

```powershell
node scripts/init.mjs work/my-video
```

```text
work/my-video/
  sources/
    audio.wav
    lyrics.txt
    timings.json
  fonts/
    your-font.ttf
  shared/
    lib/
    audio-features.json
    lyrics-timing.json
    song-map.json
    data.json
    mix-plan.json
    fonts/
  exports/
```

## Prepare the data without a model

1. Write one lyric line per line in `sources/lyrics.txt` as UTF-8, or use one line per paragraph in a `.docx`. Put section labels such as `[Verse 1]` and `[Chorus]` on their own lines. Blank lines and section labels do not count as lyric lines.
2. Listen to the source and record each line's start and end in seconds. Put one object per sung line in `sources/timings.json`, in lyric order. Optional `words` values are the starts of space-delimited words. Use `null` for an unmarked word, or omit the entire `words` field when timing only whole lines.

   ```json
   [
     {"start": 0.5, "end": 2.3, "words": [0.5, 1.3]},
     {"start": 3.0, "end": 5.3}
   ]
   ```

3. Run audio analysis, build the lyric timing, then assemble the renderer data. Use `--lang ko` for Korean, `--lang zh` for simplified Chinese, `--lang zh_hant` for traditional Chinese, or `--lang en` for English.

   ```powershell
   $p = 'work/my-video'
   python -X utf8 scripts/analyze_audio.py "$p/sources/audio.wav" "$p/shared/audio-features.json"
   python -X utf8 scripts/align_lyrics.py --lyrics "$p/sources/lyrics.txt" --timings "$p/sources/timings.json" --features "$p/shared/audio-features.json" --out "$p/shared/lyrics-timing.json"
   python -X utf8 scripts/song_map.py --features "$p/shared/audio-features.json" --lyrics "$p/shared/lyrics-timing.json" --out "$p/shared/song-map.json"
   python -X utf8 scripts/make_data.py "$p" --title 'My Video' --artist 'Artist' --font "$p/fonts/your-font.ttf" --lang en --audio 'sources/audio.wav'
   python -X utf8 scripts/mix_plan.py "$p"
   ```

`analyze_audio.py` reads audio formats supported by the local FFmpeg installation. Its beat grid estimates a steady tempo and assumes 4/4. Confirm the tempo and downbeat by ear. If the estimate is missing or wrong, run the analysis again with the correct `--bpm` and, when needed, `--downbeat-offset 0` through `3`. Use `--lyrics "$p/shared/lyrics-timing.json"` to score candidate grids against existing lyric times. Section and mix plans are starting points for the edit. If a short or uneven cut cannot reach the requested block-world share, `mix_plan.py` reports that with a nonzero exit code.

## Render with sound

`make_data.py --audio` uses a file inside the project. Give a path relative to the project root, such as `sources/audio.wav`, or a full local path inside the project. With no `--audio`, the tool selects `sources/audio.wav` when it exists. If it is absent, data assembly can continue for analysis or a silent cut and prints a message about the missing audio selection.

The selected file is written to `shared/data.json` as `"audioFile": "sources/audio.wav"`. You can also edit this field manually using a project-relative file path. HTTP and `file:` URLs are unsupported. Both Node export commands use `audioFile` by default. Their own `--audio` option takes priority and resolves relative paths from the terminal's working directory.

Review the timing and update `shared/show.js` and `shared/shorts.js` for your edit. The following commands export with the track selected in `data.json`.

```powershell
node scripts/render.mjs "$p" landscape "$p/exports/landscape.mp4"
node scripts/shorts.mjs "$p" "$p/exports/shorts"
```

For an explicit override, append `--audio "$p/sources/audio.wav"` to either export command.

## Choose a local font

Use a TrueType `.ttf` with glyphs for the title, artist, lyrics and on-screen text. The simplest setup is a single suitable font for all roles. Supply it through one of these locations, in precedence order.

- `--font path/to/your-font.ttf`
- `PIXELBLOCK_FONTS` set to a TTF or to a directory containing one TTF or a `fonts.json` registry
- `work/my-video/fonts/` with one TTF or a `fonts.json` registry

For example, choose a Latin pixel font for English, a Hangul font with the required Latin and Hangul glyphs for Korean, and a font that covers your Chinese script for Chinese. `--font-size` sets a specific raster size. The default chooses a size close to 12 pixels. Give long CJK lines enough room in the caption layout. Use repeatable `--text` flags to bake other labels assembled dynamically by the show. The tool already reads source characters from `shared/show.js`, `worlds.js`, `art.js`, `cover.js` and `shorts.js` when present. Rerun `make_data.py` when the visible text changes.

For multiple font faces, put a registry in the chosen font directory. `main` is required and must cover the captions. The `small`, `tiny`, `mono`, and `head` roles inherit `main` unless specified. `hanja` is an optional face for artwork that explicitly selects that role. `native_px` sets the target size, and `em` can fix the raster size. `ascent`, `descent`, and `license` are optional.

```json
{
  "roles": {
    "main": {"file": "text.ttf", "native_px": 12},
    "small": {"file": "caption-small.ttf", "native_px": 9},
    "head": {"file": "title.ttf", "em": 14}
  }
}
```

Font files are supplied by the project owner. Verify the font's actual license before using it commercially or sharing glyph atlases, `data.json`, or exports. The atlases contain rasterized glyph shapes and `data.json` embeds the atlases. Follow the license's redistribution and attribution terms where applicable. `--font-license` records the license text or identifier in atlas metadata. You can bake an individual atlas for inspection with `bake_pixelfont.py --font ... --text ... --out ... --strict`.

## Optional local speech recognition

Supply a local `faster-whisper` installation and a local CTranslate2 model directory containing `config.json`, `model.bin` and `tokenizer.json`. The script uses CPU inference and only opens the model directory you pass. A separately prepared vocal-only track aligned to the original timeline can improve the hint quality. Convert the selected track to 16 kHz mono signed 16-bit PCM before passing it to the ASR and alignment tools.

```powershell
$ffmpeg = if ($env:PIXELBLOCK_FFMPEG) { $env:PIXELBLOCK_FFMPEG } else { 'ffmpeg' }
& $ffmpeg -i "$p/sources/audio.wav" -ac 1 -ar 16000 -c:a pcm_s16le "$p/sources/vocals_16k.wav"
python -X utf8 scripts/asr_words.py "$p/sources/vocals_16k.wav" "$p/sources/asr-words.json" --model '<local model directory>' --lang en
python -X utf8 scripts/align_words.py --lyrics "$p/sources/lyrics.txt" --asr "$p/sources/asr-words.json" --vocals "$p/sources/vocals_16k.wav" --out "$p/shared/lyrics-timing.json"
```

Listen to the result and correct any line and word times before cutting. Pass a JSON file to `align_words.py --fix` to set individual boundaries. Line numbers start at 1 and word indices at 0. The original lyric text is used for captions in both alignment paths.

```json
{"2": {"start": 3.0, "end": 5.3, "words": {"1": 4.1}}}
```

`align_lyrics.py --asr` also accepts full JSON from a local `whisper-cli` run with DTW word timestamps. Supply `--features` with that path and review any unmatched lines reported by the tool. Continue with `song_map.py` and `make_data.py` when the timing is ready.

## Audit an export

```powershell
python -X utf8 scripts/audit_film.py "$p/exports/landscape.mp4" "$p/shared/data.json" --sheet "$p/exports/contact-sheet"
```

The film audit expects Full HD landscape or portrait, 30 fps, a matching duration, and an audio stream that lines up with the video from start to finish. It allows a small AAC encoding tolerance. Use `--silent` for a deliberately silent export and `--size 320x180` for a test resolution. The audit samples picture changes, dark frames and large luminance swings. A failed check exits with status 1. Review the film at its normal speed with sound and check the optional one-frame-per-second contact sheet. The visual checks are screening heuristics.
