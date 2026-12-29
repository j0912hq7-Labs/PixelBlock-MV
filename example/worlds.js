// World coordinates are in blocks. +Z is the doorway side of the lighthouse.
import { B, World, K, blk, tree, cubeAt, sparks } from './lib/voxkit.js'

const red = blk(B.wool, [1.08, .22, .22])
const roof = blk(B.wool, [.54, .09, .17])
const chalk = blk(B.concrete, [1.14, 1.08, .94])
const iron = blk(B.concrete, [.20, .19, .30])
const gold = blk(B.glow, [1.56, .93, .37], 2)
const jade = blk(B.grass, [.68, 1.24, 1.37])
const amber = blk(B.wool, [1.04, .58, .21])
const planks = blk(B.planks, [.8, .45, .28])
export const keeper = [55.5, 11, 58.5]

export function headland() {
  const w = new World(116, 46, 116)
  const X = 52, Z = 50
  w.fill(0, 2, 0, 115, 2, 115, B.water)
  // A broken coast on three sides keeps the far banks in frame during the orbit.
  for (let i=0; i<116; i++) for (let row=0; row<3; row++) {
    for (const side of [-1,0,1]) {
      const q = i + side*97
      const z = 1 + row*6 + Math.round(1.5*Math.sin(q*.24 + row))
      const peak = 3.8*Math.sin(q*.123 + row*3) + 1.8*Math.cos(q*.27 - row)
      const y = Math.max(4, Math.floor(17 - row*4.5 + peak + Math.sin(q * 1.7)))
      const x0 = side ? (side===1 ? 115-z : z) : i
      const z0 = side ? i : z
      const material = [K.tile,K.tile2,iron][row]
      w.fill(x0,3,z0,x0+(side?2:0),y,z0+(side?0:2),material)
      if (i % 4===0 && y>5 && row===2) tree(w,x0,y,z0,'pine',3,1)
    }
  }
  for (let a = -15; a <= 15; a++) for (let b = -15; b <= 15; b++) {
    const d = Math.hypot(a, b)
    const r = Math.sin(a * 15 + b * 7) * .65 + Math.sin(b * .8) * .45
    if (d + r > 14.3) continue
    const g = 10 - Math.floor(Math.max(0, d + r - 10.3) * 1.58)
    const x = X + a, z = Z + b
    w.fill(x, 3, z, x, g - 1, z, (a + 2 * b) % 3 === 1 ? K.tile : B.stone)
    w.set(x, g, z, d > 12.9 ? B.sand : a > -2 && a < 2 && b > 0 ? K.floor : g > 8 ? jade : K.grassY)
  }
  for (const [a,b,h] of [[-8,0,8],[-6,4,5],[-7,-5,7],[6,-5,9],[8,3,6],[4,-8,4],[-9,2,4]]) {
    tree(w,X+a,10,Z+b,'pine',h,h > 5 ? 2 : 1)
  }
  // White masonry with two bands of signal red and a cantilevered gallery.
  const box = (r,y,id) => w.fill(X-r,y,Z-r,X+r,y,Z+r,id)
  box(4,11,iron)
  for (let y = 12; y <= 24; y++) {
    const r = y > 17 ? 2 : 3
    box(r,y,(y >= 15 && y < 17) || (y >= 21 && y < 23) ? red : chalk)
    if (y === 18 || y === 19 || y === 23) {
      w.set(X,y,Z+r, gold)
      w.set(X+r,y,Z, iron)
      w.set(X-r,y,Z, gold)
    }
  }
  w.fill(X-1,12,Z+3,X+1,14,Z+3,planks)
  w.set(X+1,13,Z+3,gold)
  box(3,25,iron)
  for (let a=-1; a<=1; a++) for (let b=-1; b<=1; b++) {
    w.fill(X+a,26,Z+b,X+a,28,Z+b, gold)
    if (a*b) w.fill(X+a*2,26,Z+b*2,X+a*2,28,Z+b*2,iron)
  }
  for (let i=-3; i<=3; i+=2) for (const k of [-3,3]) {
    w.set(X+i,26,Z+k,iron)
    w.set(X+k,26,Z+i,iron)
  }
  box(3,29,roof); box(2,30,red); box(1,31,red)
  w.fill(X,32,Z,X,35,Z,iron)
  w.fill(X+1,34,Z,X+3,35,Z,amber); w.set(X+3,34,Z,B.air)
  // A jetty, handrail lights, and small offshore stacks.
  for (let z=60; z<=72; z++) {
    const level = 10 - Math.min(z - 60,6)
    w.fill(50,level,z,54,level,z,planks)
    if (!(z%3)) for (const x of [50,54]) {
      w.fill(x,3,z,x,level+1,z,K.beam)
      if (z!==60) w.set(x,level+2,z,gold)
    }
  }
  for (const [x,z,height] of [[32,41,6],[36,39,4],[70,37,5],[28,57,4],[75,57,6],[78,58,4]]) {
    w.fill(x-1,3,z-1,x+2,height,z+2,K.tile)
    w.fill(x, height+1, z, x+1, height+1, z+1, jade)
  }
  return { world:w }
}

// A moving light and a trail of motes. Reuse the same geometry across frames.
export function beam(S) {
  const a = S.t * 1.4
  const light = []
  for (let j = 0; j < 13; j++) {
    const d = 1.6 + j * .74
    light.push(cubeAt([52.5 + Math.cos(a)*d,27.5 + Math.sin(j*.58 + a)*.21,50.5 + Math.sin(a)*d],
      .12 + .06 * Math.cos(j*.5 + a), '#ffdc86', 2, j * 13))
  }
  return light
}
export function signal(S) {
  return sparks([56.16,12.22,58.96], S.t, { n:13, h:1.25, r:.91, v:.64, a:1.57 })
}
