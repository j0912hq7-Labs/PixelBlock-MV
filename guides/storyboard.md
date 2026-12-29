# Directing a PixelBlock MV shot

Start in your own project’s `shared/show.js`. [Lightkeeper](../example/show.js) is the source for the six shots you see on the project page. Each cut has a reason.

| Start | World | Action | Portrait adjustment |
|---|---|---|---|
| 0 s | Blocks | Find the keeper at the foot of the tower. | Lower the target and widen the orbit. |
| 2 s | Pixels | Reveal the last boat on the water. | Move the island towards the middle. |
| 4 s | Pixels | Move in on the keeper and the lantern. | Raise the caption so it clears the hands. |
| 6 s | Blocks | Bring the lantern up to the keeper’s face. | Give the arm space and keep the text above it. |
| 8 s | Blocks | Send a wave of light across the island. | Pull back to keep the tower in view. |
| 10 s | Pixels | Return to the sunlit harbor. | Reframe the island and its reflection. |

## Your first edit

Run `node scripts/init.mjs work/lightkeeper`. In the new `work/lightkeeper/shared/show.js`, replace the entire `shots(data) { … }` method at the end of the default export with this property. Keep the array named `shots` above the export. The code below reuses its drawings and moves the fourth cut to the word LIGHT in the sample captions.

```js
shots: [
  { ...shots[0], from: 0 },
  { ...shots[1], from: 2 },
  { ...shots[2], from: 4 },
  { ...shots[3], from: 'L4@LIGHT', snap: false },
  { ...shots[4], from: 8 },
  { ...shots[5], from: 10 }
]
```

Run `node scripts/audit_cam.mjs work/lightkeeper`. Then render only the changed section.

```sh
node scripts/render.mjs work/lightkeeper landscape work/lightkeeper/qa/lantern.mp4 --from 5.5 --to 8.5
```

To return to the original timing, set the fourth cut to `from: 6`. The timeline lives in `shared/data.json`. A real recording has its own words, so change the marker as well.

## Time references

The first shot begins at zero. The next start time ends the previous shot. Use increasing times and leave more than 0.2 seconds between cuts. Times are rounded to a 30 fps frame.

| Value | Meaning |
|---|---|
| `12.5` | Absolute seconds in `from`, local seconds in an action’s `at` field |
| `'L3'`, `'L3$'` | Start and end of lyric line 3 |
| `'L4@LIGHT'` | Start of the first token containing LIGHT on line 4 |
| `'L4@A#2'` | Start of the second matching token on line 4, if present |
| `'bar2'`, `'beat0'` | Second downbeat and initial beat phase |
| `'L3-0.3'`, `'end-2'` | An offset in seconds from an anchor |
| `at: 'LIGHT+0.2'` | Within an action, 0.2 seconds after a matching token in the shot |

String cut points snap to the nearest half beat within 0.15 seconds. Use `snap:false` for an exact word cue. Confirm timings against the recording. Interpolated words are estimates.

## Draw both worlds

**Pixel stage.** Combine a `set`, optional `props`, an `act` array and `weather`. Use the [catalog](library.md) to choose names. The `draw(S)` layer receives the current time in `S.t`, local time in `S.lt`, normalized progress in `S.u` and a pixel buffer in `S.P`. [The harbor](../example/harbor.js) draws the entire scene into this buffer. The logical sizes are 320×180 and 180×320. One logical pixel covers six output pixels per side.

**Block world.** Register the builder in `worlds` and the character palette in `voxCast`. A shot’s `vox.scene` chooses the world. The `cam` and `camP` functions return an eye, target and field of view. Use `orbit` and `dolly` from the project’s `lib/voxkit.js`. Both cameras use the same clock. [The island builder](../example/worlds.js) also defines the keeper’s position and lighting effects.

**Captions and motion.** Set `cap:false` for a shot without lyrics. Use `portrait:{cap:{pos:'top'}}` for a shot that needs extra space below. Put the transition name on the incoming shot, for example `in:'dither', inDur:0.42`. Use timeline values for motion so that seeking back to a frame reproduces the pose. Keep faces and text inside the central area in both formats.

## Short cuts and cover art

Edit `shared/shorts.js` to set boundaries in song seconds. Keep the line that re-exports the show. This example selects two separate moments on the 12-second board.

```js
export { default } from './show.js'
export const clips = [
  { n: 1, from: 0, to: 5.8 },
  { n: 2, from: 6, to: 12 }
]
```

Use `--only 2` with `scripts/shorts.mjs` to rebuild the second cut. Pick musically complete phrases for a real recording. Leave breathing room before the first syllable and after the last.

The initializer renders the sample covers once. When the title or art changes, edit `shared/cover.js`, rebuild glyphs if necessary, and draw both covers again.

```sh
node scripts/stills.mjs work/lightkeeper landscape work/lightkeeper/exports/covers --show cover.js --t 0 --one 1 --cols 1
node scripts/stills.mjs work/lightkeeper portrait work/lightkeeper/exports/covers --show cover.js --t 0 --one 1 --cols 1
```

The full-size files end in `_0.00.png`. Files beginning with `sheet_` are reduced previews. For more checks and complete export commands see the [production workflow](../SKILL.md).
