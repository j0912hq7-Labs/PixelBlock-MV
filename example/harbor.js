// Lightkeeper · a hand-built panorama shared by the film and its home page.
// Everything is drawn on an integer grid. No images, network calls or wall clock.
const { round, floor, max, min, abs, sin, cos, sqrt, PI, imul } = Math
const TAU = 2 * PI
function noise(x, y = 0) {
  let n = imul(x ^ (y * 977), 0x45d9f3b)
  n = imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
const clamp = n => max(0, min(1, n))
const mix = (a, b, u) => a + (b - a) * u
const rgb = c => (0xff000000 | ((c & 255) << 16) | (c & 0xff00) | (c >> 16)) >>> 0
function blend(a, b, u) {
  u = clamp(u)
  return (round(mix(a >> 16, b >> 16, u)) << 16) |
    (round(mix((a >> 8) & 255, (b >> 8) & 255, u)) << 8) | round(mix(a & 255, b & 255, u))
}
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]

// The painter only needs a width, a height and a Uint32Array in RGBA byte order.
export function paintHarbor(P, t, {
  night = 0, focus = 0.68, horizon = 0.61, hero = false, pan = 0, light = 1,
  breeze = 0, scale = 1, close = false, keeper = true
} = {}) {
  const { w, h, u } = P
  const N = clamp(night)
  const ink = (a, b) => blend(a, b, N)
  const wrap = (v, n) => (v % n + n) % n
  const cx = round(w * focus + pan), water = round(h * horizon)
  const unit = max(2, round(min(w / (w < h ? 30 : hero ? 59 : 43), h / 27) * scale))
  const xSun = round(cx - unit * (hero ? 6 : 7.3))
  const ySun = round(water - unit * (5.6 + N * 2))
  const radius = round(unit * (5.2 - N * 1.2))
  const dot = (x, y, c) => {
    x = round(x); y = round(y)
    if (x >= 0 && x < w && y >= 0 && y < h) u[y * w + x] = rgb(c)
  }
  const line = (x, y, n, c) => {
    x = round(x); y = round(y); n = round(n)
    if (y < 0 || y >= h || n <= 0 || x + n <= 0 || x >= w) return
    u.fill(rgb(c), y * w + max(0, x), y * w + min(w, x + n))
  }
  const rect = (x, y, a, b, c) => {
    for (let j = max(0, round(y)); j < min(h, round(y + b)); j++) line(x, j, a, c)
  }
  const poly = (pts, c) => {
    const rows = pts.map(p => p[1])
    for (let y = max(0, floor(min(...rows))); y < min(h, Math.ceil(max(...rows))); y++) {
      const xs = []
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]
        if ((y1 > y + 0.5) !== (y2 > y + 0.5)) xs.push(x1 + (x2 - x1) * (y + 0.5 - y1) / (y2 - y1))
      }
      xs.sort((a, b) => a - b)
      for (let k = 0; k < xs.length - 1; k += 2) line(round(xs[k]), y, round(xs[k + 1]) - round(xs[k]), c)
    }
  }
  const star = (x, y, s, c) => {
    line(x - s, y, 2 * s + 1, c)
    rect(x, y - s, 1, 2 * s + 1, c)
    if (s > 2) rect(x - 1, y - 1, 3, 3, c)
  }
  const gradient = (colors, p) => {
    const z = clamp(p) * (colors.length - 1), i = min(floor(z), colors.length - 2)
    return blend(colors[i], colors[i + 1], z - i)
  }
  const sky = [ink(0x171436, 0x070e27), ink(0x342165, 0x111944), ink(0x764688, 0x1d2b68),
    ink(0xd96a80, 0x36508a), ink(0xff9864, 0x506ca2), ink(0xffdf94, 0xb993ae)]
  const sea = [ink(0xe77b78, 0x4c629a), ink(0xaa547d, 0x254575), ink(0x693763, 0x152755),
    ink(0x37316a, 0x101d45), ink(0x201c47, 0x0b1635), ink(0x100f2d, 0x080e22)]
  // Broad bands of sunset, a dithered halo and a drifting bank of layered clouds.
  for (let y = 0; y < water; y++) {
    const base = gradient(sky, floor(y * 36 / water) / 36)
    for (let x = 0; x < w; x++) {
      const d = sqrt(((x - xSun) * .84) ** 2 + (y - ySun) ** 2) / radius
      const b = bayer[(x & 3) + (y & 3) * 4] / 16
      const glow = floor(max(0, 1.6 - d * .65) ** 2 * 6 + b) / 13
      const tint = blend(base, ink(0xffb554, 0x759bec), glow * .88)
      u[y * w + x] = rgb(blend(tint, 0x1c153c, hero ? .72 * clamp((xSun - x) / (w * .52)) : 0))
    }
  }
  for (let i = 0; i < w * .41; i++) {
    const x = floor(noise(i, 2) * w), y = floor((noise(i, 3) ** 1.2) * water * (.58 + .35 * N))
    const pulse = .5 + .5 * sin(i * 14 + t * (1 + noise(i, 5)))
    star(x, y, i % 21 === 5 && pulse > .54 ? 1 : 0,
      blend(ink(0x674b8a, 0x374578), 0xfff6c7, pulse * (i % 4 ? .59 : 1)))
  }
  // Sun or moon. Horizontal streaks keep the sky visible at the lower limb.
  for (let y = -radius; y <= radius; y++) {
    const r = round(sqrt(radius * radius - y * y))
    const k = (y + radius) / (2 * radius)
    if (k > .66 && k < .98 && wrap(y, 5) === 1 && N < .45) continue
    line(xSun - r, ySun + y, 2 * r + 1, ink(blend(0xfffde0, 0xffc36e, k * k), blend(0xf4ffff, 0xabdcff, k)))
  }
  function cloud(x, y, width, ht, top, bottom, seed) {
    let prev = 0
    for (let dx = 0; dx < width; dx += 2) {
      const f = dx / width
      const bound = sin(PI * f) ** .6
      const z = abs(sin(f * 9 + seed) * .29 + .52 + .13 * sin(f * 21 + seed) + .06 * sin(49 * f))
      const size = round(ht * z * bound)
      if (size > 0) {
        const j = round(ht * .17 * sin(f * 6 + seed))
        rect(x + dx, y - size + j, 2, size + 1, top)
        rect(x + dx, y + j - round(size * .56), 2, round(size * .56) + 1, bottom)
        if (size > prev + 1) dot(x + dx, y - size + j + 1, bottom)
      }
      prev = size
    }
    line(x + width * .17, y + ht * .2, width * .59, bottom)
    line(x + width * .41, y + ht * .2 + 2, width * .21, bottom)
  }
  for (let j = 0; j < 14; j++) {
    const cw = floor(w * (.08 + noise(j, 30) * .23)), y = floor(water * (.26 + noise(j, 31) * .69))
    const x = wrap(noise(j, 42) * (w + cw) - (t * (1.2 + (j % 3) * .42) + breeze * 5), w + cw) - cw
    const k = y / water, warm = max(0, 1 - abs((x + cw / 2 - xSun) / w) * 3)
    const top = blend(gradient(sky, k - .22), ink(0xffb476, 0x7691d6), .15 * warm)
    const base = blend(gradient(sky, k - .12), ink(0xffcd85, 0x6d85ba), .5 * warm)
    cloud(x, y, cw, max(2, round((.03 + noise(j, 11) * .09) * h)), top, base, j)
  }
  for (let j = 0; j < 34; j++) {
    const y = floor(water * (.63 + noise(j, 41) * .34)), x = wrap(noise(j, 44) * (w + 65) - 1.8 * t, w + 65) - 65
    line(x, y, 3 + noise(j, 45) * w * .16, ink(0xffb77c, 0x787da8))
  }
  for (let layer = 0; layer < 3; layer++) {
    const far = [ink(0xc06582, 0x4b568d), ink(0x864577, 0x323e71), ink(0x4c3266, 0x222c55)][layer]
    for (let x = 0; x < w; x++) {
      const q = x + layer * 23 + (pan + breeze * 2) * (.08 + layer * .055)
      const near = min(1, abs(x - xSun) / (radius * 2.1))
      const z = max(0, (.36 + .23 * sin(q * .073) + .11 * cos(q * .135) +
        .046 * sin(q * .376) + .22 * cos(q * .037) + .03 * noise(x, 101 + layer)))
      const size = round((3 - layer) * unit * 2.2 * z * near)
      rect(x, water - size, 1, size + 1, far)
    }
  }
  for (let y = water; y < h; y++) {
    const z = (y - water) / (h - water)
    const base = gradient(sea, Math.pow(z, .75))
    line(0, y, w, base)
    for (let j = 0; j < w / (6 + z * 19); j++) {
      const x = wrap(noise(j, y + 12) * w + sin(.7 * y + t * 1.5) * (2 + z * 4), w)
      const len = (1.4 + 9 * z) * (1 + noise(y, j) * 2)
      line(x, y, len, blend(base, j % 3 === 0 ? ink(0xff9f81, 0x8eb6ff) : 0x140f34, noise(y, j) * (.18 + .13 * (1 - z))))
    }
    const p = noise(y, 333) + .24 * sin(t * 1.8 + y * 7)
    for (let j = -1; j <= 1; j++) {
      const r = (p + .38) * radius * (.45 + z * .7)
      const xr = xSun + (j * .77 + sin(t * 1.7 + y * 5.43) * .21) * r
      const m = .43 * (1 - z) + (j === 0 ? .48 : .18) + .17 * sin(y * 9 + t * 3)
      if (p > .09) line(xr - r * .34, y, r * .68, blend(base, ink(0xffef9e, 0x91bfff), (1 - z) * m))
    }
  }
  // A tiny boat approaches the island.
  function boat(x, y, a) {
    const mast = ink(0x412249, 0x100d32)
    line(x - 7 * a, y, 14 * a, mast)
    line(x - 5 * a, y + 1, 10 * a, mast)
    rect(x, y - 13 * a, 1, 13 * a, mast)
    poly([[x - 1,y - 12 * a],[x - 1,y - 2 * a],[x - 6 * a,y - 2 * a]], ink(0xffe5bc, 0xb9bce6))
    poly([[x + 1,y - 10 * a],[x + 1,y - 2 * a],[x + 5 * a,y - 2 * a]], ink(0xf47553, 0xd9586a))
    dot(x, y - 13 * a, 0xffffaf)
    line(x - 9 * a, y + 2, 16 * a, ink(0xffb669, 0x658cdf))
  }
  boat(round(w * (hero ? .50 : .22) + sin(t * .3) * 7 + pan * .14), water + round(unit * 1.45 + sin(t * 3)), max(.75, unit / 7))
  // A diamond of unit-width columns, with shaded cliff faces below each grass tile.
  const rockL = [0x885073, 0x703d63, 0xab5266, 0x553765, 0x593767]
  const rockR = [0x392958, 0x2f2454, 0x3e2e62, 0x43295b, 0x282148]
  const grass = [0xf69652, 0xffb457, 0xeca647, 0xe37943, 0xffc665]
  const blue = 0x16193d
  const iso = (x, y, r, height, top, left, right, slope = 0) => {
    const d = r * .5, b = r + slope, bD = b * .5
    poly([[x-r,y],[x,y+d],[x,y+height+bD],[x-b,y+height]], left)
    poly([[x,y+d],[x+r,y],[x+b,y+height],[x,y+height+bD]], right)
    poly([[x-r,y],[x,y-d],[x+r,y],[x,y+d]],top)
  }
  function fir(x, y, a, seed) {
    rect(x - 1, y - a * 6, 2, a * 6, 0x4d2955)
    for (let j = 0; j < 4; j++) {
      const r = max(1, round(a * (2.1 - .39 * j)))
      const yp = y - (j + 1) * a * 1.48
      const teal = j % 2 ? ink(0x338b80, 0x255870) : ink(0x236f72, 0x244061)
      iso(x,yp,r,a * 1.34,ink(0x72bf87, 0x3f8d8f),teal,ink(0x163f59, 0x192c4a))
      if (seed % 3 === 0) line(x - r, yp, 2, 0xffba62)
    }
    dot(x, y - a * 6.1, 0xffcb6a)
  }
  const ground = round(water + 1.32 * unit)
  // Broken reflection, with a few scattered bright pixels below the gallery.
  for (let j = 0; ground + j < h; j++) {
    const c = j / (h - ground), v = (1 - c) * (9 + 3 * noise(j, 6)) * unit
    const x = cx + round(sin(.24 * j + t) * 3)
    if (noise(j, 8) > c * .81) line(x - v + round(noise(j, 13) * 4),ground + j,2 * v,blend(0x21173e,0x131332,c))
    if (noise(j, 1) > .66) line(x + cos(j * 8 + t) * unit * .63, ground + j, 1 + unit * noise(j, 2), ink(0xeb7276,0x875f83))
  }
  const columns = []
  for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) {
    const d = sqrt(a*a + b*b)
    if (d > 5.35 + 1.65 * noise(a, b)) continue
    const edge = d > 4.15, step = edge ? floor((d - 4) * (1.1 + noise(a, b) * 1.5)) : 0
    const elevate = a + b < -1 ? 1 : 0
    columns.push({ a, b, d, x: cx + (a - b) * unit,
      y: round(ground + (a + b) * unit / 2 + (step - elevate) * unit * .67), step })
  }
  const trees = [], flowers = []
  for (const {a,b,d,x,y,step} of columns.sort((p,q) => p.a + p.b - q.a - q.b)) {
    const i = floor(noise(a + 42, b) * 5), j = floor(noise(a, b + 17) * 5)
    const len = ground + unit * 7.9 - y - unit * noise(a,b) * 1.7
    const sand = d < 4.4 && abs(a-b+1) <= 1 && a+b >= 2
    iso(x,y,unit,max(unit,len),ink(grass[i],0x397a71),ink(rockL[j],0x292b55),ink(rockR[i],0x161939))
    iso(x,y,unit,round(unit * .51),ink(sand ? 0xffdc91 : grass[i],sand ? 0xdb9e76 : 0x437e76),
        ink(sand ? 0xf49861 : 0xe06a40,0x446775),ink(0x934258,0x293458))
    if (a+b > 4 && len > 2 * unit && i % 2 === 1) {
      rect(x - unit + 1,y + unit + 1,1,round(unit * .72),ink(0xd36553,0x4c4976))
    }
    if (abs(a-b) > 3 && d > 3.35 && step < 2 && noise(b+13,a) > .51 && a+b < 4.8)
      trees.push([x,y,unit * (.36 + .68 * noise(a+8,b)),i])
    else if (!sand && a+b > 1 && i > 1) flowers.push([x,y,i])
  }
  for (const tree of trees.filter(p => p[1] < ground)) fir(...tree)
  const top = ground - round(unit * .4)
  const ivory = ink(0xffe6b8, 0xb9d5e4), shade = ink(0xba7991, 0x626698)
  const red = ink(0xff4d34, 0xea4365), maroon = ink(0x972348, 0x84295d)
  const black = ink(0x271c43, 0x14142e), trim = ink(0x563459, 0x303563)
  // Tapered, striped beacon. The gallery and roof have a slight downward perspective.
  function tower(x, y, r) {
    const a = round(r * 2.23), b = round(r * 1.32), z = y - round(r * 8.5)
    const wall = (y0, y1, l, m) => {
      const f = yy => round(mix(b, a, (yy-z)/(y-z)))
      const u0 = f(y0), u1 = f(y1)
      const v = xx => round(xx * .42)
      poly([[x-u0,y0],[x,y0+v(u0)],[x,y1+v(u1)],[x-u1,y1]],l)
      poly([[x,y0+v(u0)],[x+u0,y0],[x+u1,y1],[x,y1+v(u1)]],m)
    }
    iso(x,y,a+2,r*.5,trim,black,blue)
    wall(z,y,ivory,shade)
    for (const k of [.14,.55]) wall(round(z + k * (y-z)),round(z + (k+.185) * (y-z)),red,maroon)
    for (const k of [.38,.79]) {
      rect(x - r * .96, z + k * (y-z) + 1, r * .46, r * .86, trim)
      rect(x - r * .86, z + k * (y-z) + 1, r * .26, r * .67, 0xffb34b)
    }
    rect(x + r * .51,y-r * .8,r * .89,r * 1.23,black)
    rect(x + r * .67,y-r * .7,r * .44,r * 1.11,0xfea64b)
    iso(x,z,b+round(r*.72),r*.62,trim,black,blue)
    const gh = round(r * 2.13), gy = z - gh
    rect(x-b,gy,2*b,gh,black)
    const lamp = light > .01 ? blend(0xff9043,0xfff4aa,light) : 0x7b5c75
    rect(x-b+1,gy+1,2*b-2,gh-1,lamp)
    rect(x-round(r * .67),gy+1,round(r * 1.34),gh,light>.15?0xffffda:trim)
    for (let n = -1; n <= 1; n += 2) rect(x + n * round(r*.88),gy,1,gh,0x7e384c)
    for (let i = -2; i <= 2; i++) {
      const q = round(i * r * .93)
      rect(x + q,z - r + round((b + r*.64 - abs(q))/2),1,round(r * 1.15),black)
    }
    for (let i = -b - r * .61; i <= b + r * .61; i++)
      dot(x+i, z-r + (b + r * .61 - abs(i))/2,black)
    iso(x,gy,b+round(r*.65),max(1,round(r * .42)),red,maroon,black)
    for (let j = 3; j >= 1; j--) iso(x, gy - (4-j) * r * .49, j * r * .52 + .5, r*.6,
      j === 1 ? 0xffae53 : red,j%2 ? red : 0xff8050,maroon)
    rect(x,gy-4*r,1,r*2.65,black)
    const wind = round(t*7)
    for (let i = 1; i <= round(2.1*r); i++) {
      const yy = gy - 4*r + round(sin(i*.57 + wind * .6))
      rect(x + i, yy, 1, max(1,r - i * .23), i < r ? 0xffdf69 : red)
    }
    if (light>.25) {
      const v = .5 + .5 * sin(t * 1.5)
      star(x,gy+round(gh/2),round((.48+v*.5)*r),0xffffdc)
    }
    return [x, gy + round(gh/2)]
  }
  const [lampX,lampY] = tower(cx,top,unit)
  // The beam catches a few pixels of mist on each scanline.
  const aim = cos(TAU * t / 8 + .34)
  const span = floor(aim * min(w * .46,unit * 21) * light)
  for (let i = floor(1.22 * unit); i < abs(span); i++) {
    const x = lampX + Math.sign(span) * i, thick = max(1,floor(i * .107))
    const y = round(lampY - i * .065)
    for (let j = -thick; j <= thick; j++) {
      if (x < 0 || x >= w || y+j < 0 || y+j >= h) continue
      const f = (1 - i / abs(span)) * (.4 + .38 * N) * (1 - .42 * abs(j) / thick)
      const q = (y+j)*w+x
      const c = u[q]
      const raw = (c & 255) << 16 | (c & 0xff00) | ((c >>> 16) & 255)
      u[q] = rgb(blend(raw, 0xfff6b1, floor(f * 7 + bayer[(x&3)+((y+j)&3)*4]/16)/7))
    }
  }
  for (const tree of trees.filter(p => p[1] >= ground)) fir(...tree)
  for (const [x,y,i] of flowers) {
    rect(x,y-2,1,3,0x1f5865)
    dot(x,y-3,i === 3 ? 0xfff7ba : 0xff8862)
  }
  const postX = cx - unit * 3, postY = ground + unit * 2
  rect(postX,postY-2*unit,2,unit*2,black)
  rect(postX-unit*.73,postY-unit*1.83,unit*1.8,unit*.61,maroon)
  line(postX-unit*.73,postY-unit*1.83,unit*1.8,0xffad54)
  // Individual gulls, wave crests and drifting points of light.
  for (let i=0;i<5;i++) {
    const x = round(xSun - radius * (1.16 + .29 * i) + 11 * sin(t*.43+i*.7) + breeze * 6)
    const y = round(ySun + unit * (i * .65 - .2) + sin(t*.8+i)*3)
    const k = sin(floor(t*8+i)*.75) > .07 ? 1 : -1
    line(x-1,y,3,black)
    for (const d of [-1,1]) line(x + d * 2 - (d<0?1:0),y-k,2,black)
  }
  for (let i = 0; i < 60; i++) {
    const x = floor(w * noise(i, 501)), y = round(mix(water + 2,h-1,noise(i,509)))
    if (abs(x-cx) < 9*unit && y < ground + 8*unit) continue
    if (sin(t * 2.3 + i * 73) > .7) star(x,y,i%7===1?1:0,ink(0xffdc83,0x8ddcff))
  }
  for (let i=0;i<31;i++) {
    const x = round(cx + unit * (noise(i,140) * 15 - 7.5) + sin(t * .75 + i) * 4)
    const y = round(ground - wrap(noise(i,141) * unit * 10 + t * (2 + i%3),unit * 10))
    if (abs(x-cx)>unit*2 && sin(t*2+i)>-.25) star(x,y,i%11 === 0?1:0,0xffdf83)
  }
  // The keeper has a yellow oilskin, a flying red scarf and a swinging lantern.
  function figure(x, y, k) {
    const ix=(a,b,c,d,color) => rect(x+a*k,y+b*k,c*k,d*k,color)
    const step=round(sin(t*4)), hand=round(sin(t*2))
    const rain=0xffbf27, edge=0xff7532
    ix(-4,-2,3,2,black); ix(1,-2,3,2,black)
    ix(-4,-8,8,6,black); ix(-3,-8,6,6,edge); ix(-2,-8,5,4,rain)
    ix(-5,-14,9,7,black); ix(-4,-15,7,1,black)
    ix(-4,-14,7,5,edge); ix(-3,-14,6,3,rain); ix(-1,-15,3,1,0xffdf59)
    ix(1,-12,4,4,black); ix(0,-11,4,3,0xffc091); ix(3,-11,1,2,black)
    ix(1,-12,5,1,0xffd551); ix(0,-13,4,1,0xffec97)
    ix(-4,-8,8,1,red); ix(-6,-8+step,3,2,red); ix(-8,-9+step,3,1,0xff8353)
    ix(-5,-7,3,4,maroon); ix(-5,-7,3,1,0xff8e4e)
    ix(-2,-6,1,3,0xffdf63); ix(1,-6,1,1,black); ix(1,-4,1,1,black)
    ix(-3,-2,2,1,0xff7752); ix(-4,-13,1,1,0xffe96c)
    ix(3,-7+hand,3,2,rain); ix(6,-6+hand,1,2,black)
    ix(5,-4+hand,3,3,black); ix(5,-4+hand,2,2,0xff984e); ix(6,-4+hand,1,2,0xfffdad)
  }
  if (keeper && !close) figure(cx + round(unit*1.7),ground + round(unit*2.5),max(1,round(unit / 6.2)))
  if (close) {
    // A new foreground plane rather than a crop of the distant tower.
    const y = round(h*(w<h ? .69 : .80)), x = round(w*(w<h ? .30 : .36)), a = max(3, round(min(h,w)/40))
    rect(0,y,w,h-y,ink(0x91454b,0x25234a))
    for (let j=0; j<14; j++) {
      const z = y-2*a+j*round(1.44*a)
      const tint = blend(ink(0xed9461,0x635387),ink(0x402745,0x191736),j/9)
      for (let i=-10; i<12; i++) {
        const b = x + i*10*a + (j%2 ? 4 : 1)*a
        rect(b,z,10*a-1,round(1.44*a)-1,blend(tint,0x211430,noise(i,j)*.35))
        line(b+1,z+1,a*2,blend(tint,0xffcd9c,.16))
        dot(b+a*7,z+2,black)
      }
    }
    for (let i = -4; i <= 5; i++) rect(x + i * 10 * a, y - 8 * a, a, 9*a, black)
    rect(0,y-7*a,w,a,black); rect(0,y-7*a,w,1,ink(0xffb860,0x6c7aad))
    figure(x,y+a,a)
    for(let i=0;i<12;i++) {
      const q = wrap(noise(i,80) + t*.28,1)
      star(x+6*a+round(sin(i+t*2)*q*6*a), y-2*a-q*12*a, i%3===0?1:0,0xffed7b)
    }
  }
  return { lampX, lampY, unit }
}
