// Clip boundaries in seconds. The example follows the duration of your recording.
// Replace clips with your own array of { n, from, to } objects for the final cut.
import data from './data.json' with { type: 'json' }
export { default } from './show.js'
const end = data.duration
const mid = Math.min(end / 2, 30)
export const clips = end < 8
  ? [{ n:1, from:0, to:end }]
  : [{ n:1, from:0, to:mid }, { n:2, from:mid, to:Math.min(end,60) }]
