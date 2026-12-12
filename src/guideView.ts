import * as THREE from 'three/webgpu'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { guideCount, guideStride, strandCount } from './guides'

const palette = ['#ffffff','#ff4051','#16cfed','#ffc12d']
const guideColor = new THREE.Color(palette[1])
const followerColor = new THREE.Color('#65d9ff')
const isGuide = (i:number)=>i%guideStride===0 && i/guideStride<guideCount

export function createGuideView(fur:THREE.SkinnedMesh, bindings:THREE.DataTexture) {
  const data = bindings.image.data!
  const colors = fur.geometry.getAttribute('guideStyle')
  const positions = fur.geometry.getAttribute('position')
  const sample = new THREE.Vector3()
  function nearest(point:THREE.Vector3) {
    let closest = Infinity, id = 1
    for(let i=0;i<strandCount;i++) {
      if (isGuide(i)) continue
      const dist = sample.fromBufferAttribute(positions,i).distanceToSquared(point)
      if(dist<closest) { closest = dist; id = i }
    }
    return id
  }
  let selected = nearest(new THREE.Vector3(.1,.2,.3))
  function relation(){
    const offset = selected*8
    return [0,1,2].map(i=>({
      guide:data[offset+i], id:data[offset+i]*guideStride, weight:data[offset+i+4], color:palette[i+1]
    }))
  }
  function paint(mode:string) {
    if (mode==='normal') return
    const group = new THREE.Color()
    if (mode==='links') {
      for(let i=0;i<strandCount;i++) colors.setW(i,0)
      colors.setXYZW(selected,1,1,1,.009)
      for(const {id,color} of relation()) {
        group.set(color)
        colors.setXYZW(id,group.r,group.g,group.b,.007)
      }
    } else {
      for(let i=0;i<strandCount;i++) {
        const guide = isGuide(i)
        if(mode==='groups') {
          // The three references are sorted by distance, hence descending weight.
          group.setHSL((data[i*8]*.618033989)%1,.79,.48,THREE.SRGBColorSpace)
          colors.setXYZW(i,group.r,group.g,group.b,.006)
        } else {
          const color = guide ? guideColor : followerColor
          const width = guide ? .009 : mode==='guides' ? 0 : .0011
          colors.setXYZW(i,color.r,color.g,color.b,width)
        }
      }
    }
    colors.needsUpdate = true
  }
  function root(i:number) {
    return fur.localToWorld(fur.applyBoneTransform(i,new THREE.Vector3().fromBufferAttribute(positions,i)))
  }
  function choose(point:THREE.Vector3) {
    selected = nearest(point)
    paint('links')
  }
  return {paint,relation,root,choose,get selected(){return selected}}
}

export function setupGuideInspector(view:ReturnType<typeof createGuideView>, body:THREE.SkinnedMesh,
  camera:THREE.PerspectiveCamera, orbit:OrbitControls, canvas:HTMLCanvasElement) {
  const legend = document.querySelector<HTMLElement>('#legend')!
  const overlay = document.querySelector<SVGSVGElement>('#links')!
  const savedPosition = new THREE.Vector3(), savedTarget = new THREE.Vector3()
  const ray = new THREE.Raycaster()
  let scale = 1
  function rescale(value:number) {
    savedPosition.multiplyScalar(value/scale)
    savedTarget.multiplyScalar(value/scale)
    scale = value
    orbit.minDistance = (active ? .55 : 4)*scale
    orbit.maxDistance = 18*scale
  }
  let active = false
  let neighbors = view.relation()
  function describe() {
    neighbors = view.relation()
    legend.innerHTML = '<div class="row"><span>白・補間毛 #'+view.selected+'</span><button id="overview">全体から選ぶ</button></div>'+
      neighbors.map(({guide,weight,color})=>
        `<div class="row"><span><em style="background:${color}"></em>ガイド #${guide}</span><b>${(weight*100).toFixed(1)}%</b></div>`
      ).join('')
    document.getElementById('overview')!.onclick = ()=>{
      orbit.target.set(0,0,0)
      camera.position.set(0,0,10*scale)
      orbit.update()
      tracking = false
    }
    overlay.innerHTML = neighbors.map(({color})=>
      `<line stroke="${color}" stroke-width="2" stroke-dasharray="4 3"/><circle r="5" fill="${color}"/>`
    ).join('')+'<circle r="5" fill="white"/>'
  }
  let tracking = false
  function focus(direction:THREE.Vector3) {
    tracking = true
    orbit.target.copy(view.root(view.selected))
    camera.position.copy(orbit.target).addScaledVector(direction,1.55*scale)
    orbit.update()
  }
  function setMode(mode:string) {
    const links = mode==='links'
    if (links && !active) {
      savedPosition.copy(camera.position)
      savedTarget.copy(orbit.target)
      orbit.minDistance = .55*scale
      describe()
      focus(new THREE.Vector3(.35,.15,1).normalize())
    } else if (!links && active) {
      orbit.minDistance = 4*scale
      orbit.target.copy(savedTarget)
      camera.position.copy(savedPosition)
      orbit.update()
    }
    document.getElementById('app')!.classList.toggle('inspecting',links)
    active = links
    legend.hidden = !links
    overlay.style.display = links ? 'block' : 'none'
  }
  const start = new THREE.Vector2()
  canvas.addEventListener('pointerdown',e=>start.set(e.clientX,e.clientY))
  canvas.addEventListener('pointerup',e=>{
    if(!active || start.distanceTo(new THREE.Vector2(e.clientX,e.clientY))>5) return
    const box = canvas.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2(2*(e.clientX-box.left)/box.width-1,1-2*(e.clientY-box.top)/box.height),camera)
    body.computeBoundingSphere()
    const hit = ray.intersectObject(body,false)[0]
    if (!hit?.face || !hit.barycoord) return
    const {a,b,c} = hit.face
    const p = body.geometry.getAttribute('position')
    const rest = THREE.Triangle.getInterpolatedAttribute(p,a,b,c,hit.barycoord,new THREE.Vector3())
    view.choose(rest)
    describe()
    focus(camera.position.clone().sub(hit.point).normalize())
  })
  function update(){
    if(!active) return
    const root = view.root(view.selected)
    if(tracking) {
      camera.position.add(root.clone().sub(orbit.target))
      orbit.target.copy(root)
      camera.updateMatrixWorld()
    }
    const width = canvas.clientWidth, height = canvas.clientHeight
    const project = (p:THREE.Vector3)=>{
      p.project(camera)
      return [(p.x+1)*width/2,(1-p.y)*height/2]
    }
    const [x,y] = project(root)
    const circles = overlay.querySelectorAll('circle')
    const dot = (i:number,x:number,y:number)=>{
      circles[i].setAttribute('cx',String(x))
      circles[i].setAttribute('cy',String(y))
    }
    dot(3,x,y)
    overlay.querySelectorAll('line').forEach((line,i)=>{
      const [u,v] = project(view.root(neighbors[i].id))
      dot(i,u,v)
      line.setAttribute('x1',String(x))
      line.setAttribute('y1',String(y))
      line.setAttribute('x2',String(u))
      line.setAttribute('y2',String(v))
    })
  }
  return {setMode,update,rescale}
}
