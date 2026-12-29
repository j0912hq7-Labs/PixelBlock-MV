// Six storyboard beats. Replace these with the events in your own song.
// The pixel shots and the voxel shots share one clock, one character and one location.
import { voxPerson, dolly, orbit } from './lib/voxkit.js'
import { headland, keeper, beam, signal } from './worlds.js'
import { paintHarbor } from './harbor.js'

const coat = voxPerson({
  scarf:'#ffb225', top:'#ffb225', bot:'#544066', collar:'#e94336',
  pack:'#8d3f4f', shoe:'#30233e', coat:'#f4871e'
})
const lightkeeper = S => [{
  who: 'keeper', at: keeper, item: 'lantern', size: 1.18, yaw: -12,
  waveR: -.85 - .66 * Math.sin(Math.PI * S.u), headYaw: 18 * Math.cos(S.lt * 2.5),
  headPitch: -9 * Math.sin(Math.PI * S.u)
}]
const tower = {
  scene:'headland', style:'dusk', sun:[15,144], chars:lightkeeper, things:beam,
  cam: orbit([52.5,18.7,51], [52,45], [5,10], 57, 81, 49),
  camP: orbit([52.5,17,51], [49,43], [8,13], 63, 77, 58),
  shadowAt:[52,13,51], shadowR:27, clouds:.53, fog:.36
}
const shots = [
  { vox:tower },
  { in:'dither', draw:S => paintHarbor(S.P,S.t,{
    focus:S.W>S.H ? .68 : .60, horizon:S.W>S.H ? .59 : .52, pan:6-12*S.u, night:.08+.5*S.u, light:0
  }) },
  { in:'push', portrait:{cap:{pos:'top'}}, draw:S => paintHarbor(S.P,S.t,{
    focus:S.W>S.H ? .76 : .65, horizon:S.W>S.H ? .58 : .48, close:true, night:.72, light:.15, pan:3*S.u
  }) },
  { in:'mosaic', portrait:{cap:{pos:'top'}}, vox:{ ...tower, style:'moon', sun:[34,60], things:signal,
    cam:dolly([56.9,13.35,63.1],[56.56,12.76,61.94],[55.5,12.36,58.5],[55.55,12.39,58.5],45),
    camP:dolly([57.6,13.2,63.1],[55.9,12.6,62.2],[55.5,12.4,58.5],[55.5,12.26,58.5],59)
  } },
  { in:'sweep', vox:{ ...tower, style:'moon', styleB:'sunrise', sun:[16,133],
    cam:orbit([52.5,18.5,51], [45,52], [5,14], 94, 123, 50),
    camP:orbit([52.5,18,51], [43,54], [8,13], 91, 115, 61),
    wave:S=>({origin:[52.5,27,50.5], t0:S.t - S.lt, speed:44/S.dur, full:38})
  } },
  { in:'dither', draw:S => paintHarbor(S.P,S.t,{
    focus:S.W>S.H ? .64 : .58, horizon:S.W>S.H ? .58 : .51, pan:6*S.u, night:.19*(1-S.u)
  }) }
]
export default {
  cast:{ keeper:{ hair:'short', top:'y2' } },
  voxCast:{ keeper:coat }, worlds:{ headland },
  captions:{ skin:'bare', lead:0, tail:.12, over:{on:'#ffdf74',dim:'#d6cce7'} },
  // For a new recording, repeat a six-shot study until you write a custom board.
  // You can also replace this function with a fixed array, e.g. from: 'L4@LIGHT'.
  shots(data) {
    const n = data.duration < 3 ? Math.max(1,Math.floor(data.duration)) :
      data.duration < 10 ? Math.max(2,Math.round(data.duration/2)) : 6*Math.max(1,Math.round(data.duration/14))
    return Array.from({length:n}, (_,i) => ({
      ...shots[i % shots.length], from: data.duration*i/n, inDur:.42, snap:false,
      ...(i && i % shots.length === 0 ? {in:'checker'} : {})
    }))
  }
}
