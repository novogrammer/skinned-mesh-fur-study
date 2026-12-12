import './style.css'
import * as THREE from 'three/webgpu'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createTail } from './tail'
import { setupGuideInspector } from './guideView'
import { guideCount } from './guides'
import { addFur } from './fur'

const palettes = [
  ['レッサーパンダ','#ef792e','#572419','#fff1cf'],
  ['シルバー','#939ca8','#343743','#ffffff'],
  ['抹茶','#9ba858','#354933','#fffac9'],
  ['ベリー','#db7595','#733457','#ffede7'],
]
const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <div id="stage"><svg id="links" aria-hidden="true"></svg></div>
  <header><svg width="38" height="38" viewBox="0 0 38 38" fill="none" stroke="#ea682a" stroke-width="4" stroke-linecap="round">
  <path d="M3 25Q10 24 14 5 M8 31Q18 27 22 5 M16 33Q26 27 30 9 M26 33Q32 28 35 18"/></svg>
  <div><h1>Fur Study</h1><small>THREE.JS / SKINNED MESH</small></div></header>
  <div id="stats" aria-label="描画統計" title="頂点数には表示モードで隠した毛の処理も含みます。三角形数と描画回数には影と画面出力用の描画も含みます。ワイヤー表示は元の面数で集計します。">
    <span><b id="fps">–</b> FPS</span><span><b id="vertices"></b> 頂点</span>
    <span><b id="triangles"></b> 三角形</span><span><b id="calls"></b> Draw calls</span>
  </div>
  <section>
    <div class="row"><strong>ファー</strong><button id="toggle" role="switch" aria-label="ファー" aria-checked="true"></button></div>
    <nav aria-label="設定">
      <button aria-controls="appearance" aria-pressed="true">見た目</button>
      <button aria-controls="grooming" aria-pressed="false">毛並み</button>
      <button aria-controls="motion" aria-pressed="false">動き</button>
      <button aria-controls="light" aria-pressed="false">光</button>
      <button aria-controls="structure" aria-pressed="false">構造</button>
    </nav>
    <div id="appearance">
    <label>毛の長さ <output></output><input type="range" min="1" max="40" value="22" id="length"></label>
    <label>密度 <output></output><input type="range" min="1" max="100" value="85" id="density"></label>
    <div class="row">カラー<div id="colors">${palettes.map(([name,c,b])=>`<button aria-label="${name}" title="${name}" style="background:linear-gradient(135deg,${c} 55%,${b} 55%)"></button>`).join('')}</div></div>
    </div>
    <div id="grooming" hidden>
      <label>毛流れ <output></output><input type="range" min="0" max="100" value="56" id="flow"></label>
      <label>毛束のまとまり <output></output><input type="range" min="0" max="100" value="44" id="clumping"></label>
      <label>縮れ <output></output><input type="range" min="0" max="100" value="22" id="frizz"></label>
      <label>カール <output></output><input type="range" min="0" max="100" value="8" id="curl"></label>
      <label>長さのばらつき <output></output><input type="range" min="0" max="100" value="34" id="variation"></label>
    </div>
    <div id="motion" hidden>
      <label>硬さ <output></output><input type="range" min="40" max="400" value="150" id="stiffness"></label>
      <label>減衰 <output></output><input type="range" min="1" max="40" value="12" id="damping"></label>
      <label>重力 <output></output><input type="range" min="0" max="25" step="0.1" value="9.8" id="gravity"></label>
      <label>慣性 <output></output><input type="range" min="0" max="2" step="0.05" value="0.75" id="inertia"></label>
      <label>風 <output></output><input type="range" min="0" max="30" step="0.5" value="3" id="wind"></label>
      <label>動作速度 <output></output><input type="range" min="0" max="3" step="0.1" value="1" id="speed"></label>
    </div>
    <div id="light" hidden>
      <label>異方性反射 <output></output><input type="range" min="0" max="100" value="52" id="sheen"></label>
      <label>反射の広がり <output></output><input type="range" min="0" max="100" value="45" id="roughness"></label>
      <label>セルフシャドウ <output></output><input type="range" min="0" max="100" value="65" id="shadow"></label>
      <label>光の方位 <output></output><input type="range" min="-180" max="180" value="-52" id="azimuth"></label>
    </div>
    <div id="structure" hidden>
      <label class="row">表示<select id="display">
        <option value="normal">通常表示</option>
        <option value="guides">ガイドのみ</option>
        <option value="highlight">ガイド強調</option>
        <option value="links">補間関係</option>
        <option value="groups">ガイド別色分け</option>
      </select></label>
      <div id="legend" hidden></div>
      <p id="description"></p>
      <label class="row">セグメント数<select id="segments"><option>3</option><option>4</option><option>5</option></select></label>
      <label class="row">物理演算<input type="checkbox" id="simulate" checked></label>
      <label class="row">ワイヤーフレーム<input type="checkbox" id="wire"></label>
      <label class="row">節点を表示<input type="checkbox" id="inspect"></label>
      <p>節点表示では節の境目を黄色で示します。</p>
    </div>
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
const {fur, guideView, uniforms, physics, grooming, lighting, setAngle, drawShadows, step, setDensity, configure} = addFur(mesh)

const inspector = setupGuideInspector(guideView,mesh,camera,orbit,renderer.domElement)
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
const sliders = document.querySelectorAll<HTMLInputElement>('input[type=range]')
const tabs = document.querySelectorAll<HTMLButtonElement>('nav button')
tabs.forEach(tab=>tab.onclick = ()=>{
  tabs.forEach(button=>{
    const active = button === tab
    button.setAttribute('aria-pressed',String(active))
    document.getElementById(button.getAttribute('aria-controls')!)!.hidden = !active
  })
})
let playing = true, time = 0, motionSpeed = 1
function setPlaying(value:boolean){
  playing = value
  play.innerHTML = playing ? '<i></i>一時停止' : '<i class="paused"></i>再生'
}
function setVisible(value:boolean){
  if (value && !fur.visible) initialize = true
  fur.visible = value
  if (!value) {
    display.value = 'normal'
    structure()
  }
  display.disabled = !value
  toggle.setAttribute('aria-checked',String(value))
  sliders.forEach(el=>el.disabled = !value && !['speed','azimuth','shadow'].includes(el.id))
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
  let text = el.value
  if (el.id === 'length') {
    uniforms.lengthScale.value = value/100
    initialize = true
    text = (value/100).toFixed(2)
  } else if (el.id === 'density') {
    setDensity(value)
    text += '%'
  } else if (Object.hasOwn(grooming,el.id)) {
    grooming[el.id as keyof typeof grooming].value = value/100
    text += '%'
    if (!playing || el.id === 'variation') initialize = true
  } else if (el.id === 'azimuth') {
    setAngle(value)
    text += '°'
  } else if (Object.hasOwn(lighting,el.id)) {
    lighting[el.id as keyof typeof lighting].value = value/100
    text += '%'
  } else if (el.id === 'speed') {
    motionSpeed = value
    text = value.toFixed(1)+'×'
  } else {
    physics[el.id as keyof typeof physics].value = value
  }
  el.parentElement!.querySelector('output')!.value = text
  const min = Number(el.min)
  el.style.setProperty('--fill',100*(value-min)/(Number(el.max)-min)+'%')
}
let initialize = true
const segments = document.querySelector<HTMLSelectElement>('#segments')!
const simulate = document.querySelector<HTMLInputElement>('#simulate')!
const wire = document.querySelector<HTMLInputElement>('#wire')!
const inspect = document.querySelector<HTMLInputElement>('#inspect')!
const display = document.querySelector<HTMLSelectElement>('#display')!
const descriptions:Record<string,string> = {
  normal:'節点表示では最大800本に絞ります。',
  guides:`物理演算するガイド毛 ${guideCount.toLocaleString('ja-JP')} 本を赤で表示します。`,
  highlight:'赤がガイド毛、水色が動きを補間した毛です。',
  links:'しっぽの表面をクリックして補間毛を選択できます。点線は毛根同士を結びます。',
  groups:'最も影響の強いガイドが同じ毛を、同じ色で表示します。'
}
function structure(event?:Event){
  configure(Number(segments.value),wire.checked,inspect.checked,display.value)
  inspector.setMode(display.value)
  document.getElementById('description')!.textContent = descriptions[display.value]
  if (event?.target === segments || event?.target === simulate) initialize = true
}
for (const el of [segments,simulate,wire,inspect,display]) el.onchange = structure
function reset(){
  display.value = 'normal'
  segments.value = '3'
  simulate.checked = true
  wire.checked = inspect.checked = false
  structure()
  initialize = true
  orbit.reset()
  resize()
  time = uniforms.clock.value = 0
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
let last = performance.now(), sampleStart = 0, frames = -1
const fps = document.getElementById('fps')!
const vertices = document.getElementById('vertices')!
const triangles = document.getElementById('triangles')!
const calls = document.getElementById('calls')!
let lastCount = -1
function updateStats(now:number) {
  // Exclude startup and shader compilation from the first FPS sample.
  frames++
  if (frames === 1 && !sampleStart) {
    sampleStart = now
    frames = 0
  }
  if (sampleStart && now-sampleStart >= 500) {
    fps.textContent = String(Math.round(frames*1000/(now-sampleStart)))
    frames = 0
    sampleStart = now
  }
  const count = fur.visible ? fur.geometry.instanceCount : 0
  const total = mesh.geometry.getAttribute('position').count + count*(Number(segments.value)+1)*2
  const key = (wire.checked ? -total : total) * 2 + Number(lighting.shadow.value > 0)
  if (lastCount === key) return
  lastCount = key
  vertices.textContent = total.toLocaleString()
  // r187 counts the six wire indices per triangle as two triangles.
  const extra = wire.checked ? count*Number(segments.value)*2 : 0
  triangles.textContent = (renderer.info.render.triangles-extra).toLocaleString()
  calls.textContent = String(renderer.info.render.drawCalls)
}
renderer.setAnimationLoop(now=>{
  const delta = playing ? THREE.MathUtils.clamp((now-last)/1000,0,0.06) : 0
  time += delta * motionSpeed
  last = now
  uniforms.clock.value += delta
  animate(time)
  if (fur.visible && (initialize || delta > 0)) step(renderer,initialize || !simulate.checked ? 0 : delta)
  initialize = false
  orbit.update()
  inspector.update()
  drawShadows(renderer,scene)
  renderer.render(scene,camera)
  updateStats(now)
})
