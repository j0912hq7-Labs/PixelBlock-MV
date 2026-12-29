import { paintHarbor } from '../example/harbor.js'

const $ = selector => document.querySelector(selector)
const $$ = selector => [...document.querySelectorAll(selector)]
const root = document.documentElement
const reduced = matchMedia('(prefers-reduced-motion:reduce)')
const phone = matchMedia('(max-width:700px),(max-aspect-ratio:4/5) and (max-width:1024px)')
const canvas = $('.art canvas')
const context = canvas.getContext('2d', { alpha:false })
const toggle = $('#motion'), day = $('#day')
const status = $('[role="status"]')
let clock = 2.86, light = 0, wanted = 0, wind = 0, targetWind = 0, timer = 0, last = 0
let paused = reduced.matches, visible = true, frame

function labels() {
  root.classList.toggle('paused',paused)
  root.classList.toggle('night',!!wanted)
  toggle.setAttribute('aria-label',paused ? toggle.dataset.play : toggle.dataset.pause)
  day.setAttribute('aria-label',wanted ? day.dataset.sun : day.dataset.moon)
  toggle.title = toggle.getAttribute('aria-label')
}
function resize() {
  if (!context) return
  const ratio = canvas.clientWidth / Math.max(1,canvas.clientHeight)
  const h = phone.matches ? 205 : 252
  const w = Math.max(168,Math.min(840,Math.round(h*ratio)))
  if (frame && w === canvas.width && h === canvas.height) return
  canvas.width = w
  canvas.height = h
  frame = context.createImageData(w,h)
  draw()
}
function draw() {
  if (!context || !frame) return
  const {width:w,height:h} = canvas
  const tall = phone.matches
  paintHarbor({w,h,u:new Uint32Array(frame.data.buffer)},clock,{
    hero:!tall, focus:tall ? .62 : .761, horizon:tall ? .60 : .59,
    night:light, breeze:wind, pan:Math.round(wind*3),
    scale:tall ? Math.min(1.04, .96*h/Math.min(w,h)) : Math.min(1.04, w/355, Math.max(.77,1.77*h/w))
  })
  context.putImageData(frame,0,0)
}
function advance(now) {
  timer = 0
  if (document.hidden || !visible || paused) { last = 0; return }
  if (!last || now-last >= 1000/16) {
    const dt = last ? Math.min(.12,(now-last)/1000) : .016
    last = now
    clock += dt
    light += Math.sign(wanted-light) * Math.min(Math.abs(wanted-light),dt*.92)
    wind += (targetWind-wind)*Math.min(.46,dt*4)
    draw()
  }
  schedule()
}
function schedule() {
  if (context && visible && !paused && !document.hidden && !timer)
    timer = requestAnimationFrame(advance)
}
function motion(value) {
  paused = value
  if (paused) { light=wanted; draw() }
  labels()
  schedule()
}
toggle.addEventListener('click',()=>motion(!paused))
reduced.addEventListener('change',e=>motion(e.matches))
day.addEventListener('click',()=>{
  wanted = 1-wanted
  if (paused) { light=wanted; draw() }
  labels()
})
$('.hero').addEventListener('pointermove',e=>{
  if (!paused && e.pointerType==='mouse') targetWind = e.clientX/innerWidth*2-1
})
$('.hero').addEventListener('pointerleave',()=>{ targetWind=0 })
document.addEventListener('visibilitychange',schedule)
if ('IntersectionObserver' in window) new IntersectionObserver(([entry])=>{
  visible=entry.isIntersecting
  schedule()
}).observe(canvas)
if ('ResizeObserver' in window) new ResizeObserver(resize).observe(canvas)
window.addEventListener('resize',resize)
if (!context) { day.remove(); toggle.remove() }
else { labels(); resize(); schedule() }

// One video element, two camera paths. Keep the same frame when the format changes.
const video = $('video'), screen = $('.screen'), cuts = $$('[data-shot]'), formats = $$('[data-format]')
let format = 'landscape', pending = null
const player=$('.player'), play=$('#start'), expand=$('#expand')
const seek=$('.transport input'), counter=$('.transport time'), direct=$('.direct')
const stamp = t => '0:'+String(Math.floor(t)).padStart(2,'0')
function updateTransport(t) {
  const paused=video.paused||video.ended
  const verb=paused ? play.dataset.start : play.dataset.stop
  play.title=verb
  play.setAttribute('aria-label',verb)
  play.querySelector('use').setAttribute('href',paused?'#play':'#pause')
  seek.value=String(t)
  seek.setAttribute('aria-valuetext',stamp(t)+' / 0:12')
  seek.style.setProperty('--point',100*t/12+'%')
  counter.textContent=stamp(t)
}
function toggleFilm(){
  if (!video.paused) return video.pause()
  playFrom(video.ended ? 0 : pending ?? video.currentTime)
}
function fullscreenLabel() {
  const label = document.fullscreenElement===player ? expand.dataset.close : expand.dataset.open
  expand.title=label
  expand.setAttribute('aria-label',label)
}
play.addEventListener('click',toggleFilm)
video.addEventListener('click',toggleFilm)
seek.addEventListener('input',()=>{
  const t=seek.valueAsNumber
  pending=video.readyState ? null : t
  video.currentTime=t
  mark()
})
if (!document.fullscreenEnabled && !video.webkitEnterFullscreen) expand.hidden=true
expand.addEventListener('click',async()=>{
  try {
    if (document.fullscreenElement===player) await document.exitFullscreen()
    else if (document.fullscreenEnabled) await player.requestFullscreen()
    else video.webkitEnterFullscreen()
  } catch { direct.hidden=false }
})
document.addEventListener('fullscreenchange',fullscreenLabel)
fullscreenLabel()
player.addEventListener('keydown',e=>{
  if (e.code==='Space' && !e.target.closest('button,input')) {
    e.preventDefault()
    toggleFilm()
  }
})
video.addEventListener('error',()=>{direct.hidden=false})
video.addEventListener('canplay',()=>{direct.hidden=true})
video.addEventListener('play',mark)
video.addEventListener('pause',mark)
video.addEventListener('ended',mark)
function mark() {
  const frameTime = pending ?? video.currentTime
  updateTransport(frameTime)
  const n = Math.min(cuts.length-1,Math.floor(frameTime/2))
  cuts.forEach((b,i)=>{ if(i===n) b.setAttribute('aria-current','true'); else b.removeAttribute('aria-current') })
}
function playFrom(seconds) {
  pending = null
  if (video.readyState === 0) pending = seconds
  video.currentTime = seconds
  mark()
  video.play().catch(()=>mark())
}
function switchFormat(next) {
  if (next === format) return
  const wasPlaying = !video.paused && !video.ended
  const t = pending ?? (video.ended ? 0 : video.currentTime)
  format=next
  formats.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.format===format)))
  screen.classList.toggle('portrait',format==='portrait')
  pending=t
  video.pause()
  video.poster = 'site/media/'+format+'.webp'
  video.width = format==='portrait'?720:1280
  video.height = format==='portrait'?1280:720
  direct.href='site/media/'+format+'.mp4'
  video.src=direct.href
  video.load()
  if (wasPlaying) video.play().catch(()=>{})
  mark()
}
video.addEventListener('loadedmetadata',()=>{
  if (pending !== null) {
    const next=pending
    pending=null
    video.currentTime=Math.min(next,video.duration)
  }
  mark()
})
video.addEventListener('timeupdate',mark)
video.addEventListener('seeked',mark)
const viewScreen = ()=>{
  const bounds = player.getBoundingClientRect()
  if (bounds.top < 0 || bounds.bottom > innerHeight)
    player.scrollIntoView({block:'center',behavior:reduced.matches?'instant':'smooth'})
}
formats.forEach(b=>b.addEventListener('click',()=>{switchFormat(b.dataset.format);viewScreen()}))
cuts.forEach(b=>b.addEventListener('click',()=>{playFrom(+b.dataset.shot*2);viewScreen()}))
$('#watch').addEventListener('click',e=>{
  e.preventDefault()
  if(location.hash!=='#film')history.pushState(null,'','#film')
  player.scrollIntoView({block:'center',behavior:reduced.matches?'instant':'smooth'})
  playFrom(0)
})
$$('.copy').forEach(b=> {
  let reset
  b.addEventListener('click',async()=>{
    clearTimeout(reset)
    const code=b.parentElement.querySelector('code')
    try {
      await navigator.clipboard.writeText(code.innerText)
      b.textContent=b.dataset.done
      status.textContent=b.dataset.done
    } catch {
      const range=document.createRange()
      range.selectNodeContents(code)
      const selection=getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      status.textContent=b.dataset.select
      b.textContent=b.dataset.select
    }
    reset=setTimeout(()=>{b.textContent=b.dataset.copy;status.textContent=''},2000)
  })
})
// Translated pages share section IDs, so switching language keeps the reader's place.
function relink() {
  const target = ['#film','#make'].includes(location.hash) ? location.hash : ''
  $$('.locales a').forEach(a=>a.hash=target)
}
relink()
addEventListener('hashchange',relink)
$('#watch').addEventListener('click',relink)
mark()
root.classList.add('js')
video.controls=false
if (video.error) direct.hidden=false
