import './style.css'
import * as THREE from 'three/webgpu'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createTail } from './tail'
import { addFur } from './fur'

const palettes = [
  ['レッサーパンダ','#ef792e','#572419','#fff1cf'],
  ['シルバー','#939ca8','#343743','#ffffff'],
  ['抹茶','#9ba858','#354933','#fffac9'],
  ['ベリー','#db7595','#733457','#ffede7'],
]
const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <div id="stage"></div>
  <header><svg width="38" height="38" viewBox="0 0 38 38" fill="none" stroke="#ea682a" stroke-width="4" stroke-linecap="round">
  <path d="M3 25Q10 24 14 5 M8 31Q18 27 22 5 M16 33Q26 27 30 9 M26 33Q32 28 35 18"/></svg>
  <div><h1>Fur Study</h1><small>THREE.JS / SKINNED MESH</small></div></header>
  <section>
    <div class="row"><strong>ファー</strong><button id="toggle" role="switch" aria-label="ファー" aria-checked="true"></button></div>
    <label>毛の長さ <output></output><input type="range" min="1" max="40" value="22" id="length"></label>
    <label>密度 <output></output><input type="range" min="1" max="100" value="85" id="density"></label>
    <div class="row">カラー<div id="colors">${palettes.map(([name,c,b])=>`<button aria-label="${name}" title="${name}" style="background:linear-gradient(135deg,${c} 55%,${b} 55%)"></button>`).join('')}</div></div>
    <div class="row footer"><button id="play"></button>
    <button id="reset"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/></svg>リセット</button></div>
  </section>
  <aside>ドラッグで回転　/　スクロールでズーム</aside>`

const stage = document.querySelector<HTMLElement>('#stage')!
const forceWebGL = new URLSearchParams(location.search).get('backend') === 'webgl'
const renderer = new THREE.WebGPURenderer({antialias:true,alpha:true,forceWebGL})
await renderer.init()
const backend = 'isWebGPUBackend' in renderer.backend ? 'WebGPU' : 'WebGL 2'
document.querySelector('small')!.textContent = 'SKINNED MESH / ' + backend
stage.append(renderer.domElement)
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(32,1,0.1,60)
camera.position.set(0,0,10)
const orbit = new OrbitControls(camera,renderer.domElement)
orbit.enablePan = false
orbit.minDistance = 4
orbit.maxDistance = 18
orbit.enableDamping = true
const {mesh,animate} = createTail()
scene.add(mesh)
const {fur, uniforms, step, setDensity} = addFur(mesh)

function resize(){
  const {clientWidth:w,clientHeight:h} = stage
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  renderer.setSize(w,h)
  camera.aspect = w/h
  camera.zoom = Math.min(1.04,camera.aspect*1.42)
  camera.updateProjectionMatrix()
}
new ResizeObserver(resize).observe(stage)
resize()

const toggle = document.querySelector<HTMLButtonElement>('#toggle')!
const play = document.querySelector<HTMLButtonElement>('#play')!
const colors = document.querySelectorAll<HTMLButtonElement>('#colors button')
const sliders = document.querySelectorAll<HTMLInputElement>('input')
let playing = true, time = 0
function setPlaying(value:boolean){
  playing = value
  play.innerHTML = playing ? '<i></i>一時停止' : '<i class="paused"></i>再生'
}
function setVisible(value:boolean){
  fur.visible = value
  toggle.setAttribute('aria-checked',String(value))
  sliders.forEach(el=>el.disabled = !value)
}
function selectColor(i:number){
  const [,base,band,tip] = palettes[i]
  uniforms.coat.value.set(base)
  uniforms.band.value.set(band)
  uniforms.tip.value.set(tip)
  colors.forEach((el,j)=>el.setAttribute('aria-pressed',String(i===j)))
}
function update(el:HTMLInputElement){
  const value = el.valueAsNumber
  const length = el.id==='length'
  if(length) uniforms.lengthScale.value = value/100
  else setDensity(value)
  el.parentElement!.querySelector('output')!.value = length ? (value/100).toFixed(2) : value+'%'
  el.style.setProperty('--fill',100*(value-1)/(Number(el.max)-1)+'%')
}
let initialize = true
function reset(){
  initialize = true
  orbit.reset()
  resize()
  time = 0
  setPlaying(!matchMedia('(prefers-reduced-motion: reduce)').matches)
  setVisible(true)
  selectColor(0)
  sliders.forEach(el=>{el.value = el.defaultValue; update(el)})
}
sliders.forEach(el=>el.oninput = ()=>update(el))
colors.forEach((el,i)=>el.onclick = ()=>selectColor(i))
toggle.onclick = ()=>setVisible(!fur.visible)
play.onclick = ()=>setPlaying(!playing)
document.querySelector<HTMLButtonElement>('#reset')!.onclick = reset
reset()
let last = performance.now()
renderer.setAnimationLoop(now=>{
  const delta = playing ? THREE.MathUtils.clamp((now-last)/1000,0,0.06) : 0
  time += delta
  last = now
  uniforms.clock.value = time
  animate(time)
  if (initialize || delta > 0) step(renderer,initialize ? 0 : delta)
  initialize = false
  orbit.update()
  renderer.render(scene,camera)
})
