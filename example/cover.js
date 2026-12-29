import { paintHarbor } from './harbor.js'

function titleLines(S, title, room) {
  // Prefer whole words. Split an individual long run on character boundaries.
  const rows = []
  let row = ''
  for (const token of title.split(/(\s+)/u)) {
    if (S.textW(row + token) <= room) { row += token; continue }
    if (row.trim()) rows.push(row.trim())
    row = ''
    for (const ch of token.trim()) {
      if (row && S.textW(row + ch) > room) { rows.push(row); row='' }
      row += ch
    }
  }
  if (row.trim()) rows.push(row.trim())
  return rows
}
export default {
  cast: {},
  shots:[{
    cap:false,
    draw(S) {
      const wide = S.W > S.H
      paintHarbor(S.P,3.45,{focus:wide ? .747 : .60, horizon:wide ? .59 : .61, hero:wide})
      const title = String(S.title ?? '').trim(), room = Math.floor(S.W * (wide ? .51 : .89))
      const k = Math.max(1,Math.min(3,Math.floor(room / Math.max(1,S.textW(title)))))
      const rows = titleLines(S,title,Math.floor(room/k))
      const size = (S.fonts.main.native + 4) * k
      if (rows.length * size > (wide ? 117 : 97) || rows.some(row=>S.textW(row,{k}) > room))
        throw new Error('Cover title is too long. Use a shorter display title in cover.js.')
      const y = (wide ? 68 : 48) - Math.min(36,Math.floor((rows.length-1)*size/2))
      rows.forEach((row,i)=>{
        const x = wide ? 12 : (S.W - S.textW(row,{k}))/2
        S.text(row,x,y+i*size,{ k, color:'#fff2cf', outline:'#231337', shadow:{color:'#cf493d',dx:1,dy:2} })
      })
    }
  }]
}
