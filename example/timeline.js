// Original 5×7 capitals for the six silent demo captions. One hex pair per row.
export function alphabet() {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789?.-:!'
  const masks = [
    '0e11111f111111','1e11111e11111e','0f10101010100f','1e11111111111e','1f10101e10101f','1f10101e101010',
    '0f10101711110e','1111111f111111','0e04040404040e','0702020202120c','11121418141211','1010101010101f',
    '111b1515111111','11191915131311','0e11111111110e','1e11111e101010','0e11111115120d','1e11111e141211',
    '0f10100e01011e','1f040404040404','1111111111110e','111111110a0a04','1111111515150a','11110a040a1111',
    '11110a04040404','1f01020408101f',
    '0e11131519110e','040c040404040e','0e11010608101f','1e01010e01011e','02060a121f0202',
    '1f10101e01011e','0e10101e11110e','1f010204040404','0e11110e11110e','0e11110f01010e',
    '0e110102040004','00000000000606','0000001f000000','00060600060600','04040404040004'
  ]
  const glyphs = {}
  for (const [i,ch] of [...letters].entries()) {
    const rows = masks[i].match(/../g).map(q => parseInt(q,16).toString(2).padStart(5,'0').replaceAll('0','.').replaceAll('1','#'))
    glyphs[ch] = glyphs[ch.toLowerCase()] = { w:6, oy:1, rows }
  }
  return { native:7, asc:7, desc:0, space:4, glyphs }
}

export function timeline() {
  const cards = ['HARBOR AT DUSK','THE LAST BOAT','A LANTERN','ONE LITTLE LIGHT','THE BEACON TURNS','SAFE AT HOME']
  const lines = cards.map((text,i) => {
    const start = 2*i+.25, end = start+1.45, tokens=text.split(' ')
    return { i:i+1, start, end, text, section:'study', words:tokens.map((w,k) => ({
      w, start:start+k*(end-start)/tokens.length, end:start+(k+1)*(end-start)/tokens.length
    })) }
  })
  return {
    schema:'pixelblock-data-v1', title:'LIGHTKEEPER', artist:'PixelBlock MV', lang:'en',
    duration:12, beat:{period:.5,phase:0}, downs:[0,2,4,6,8,10], energy:Array(48).fill(.5),
    sections:[{kind:'study',start:0,end:12}], lines, fonts:{main:alphabet()}
  }
}
