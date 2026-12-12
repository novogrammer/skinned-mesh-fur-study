import { gravity } from './physical'
import { createGuideView } from './guideView'
import { guideBindings, guideCount, guideStride, strandCount as count } from './guides'
import { createLighting } from './lighting'
import { createFlowMap, createClumpSampler } from './groom'
import { createTailFrameSampler } from './tail'
import * as THREE from 'three/webgpu'
import {
  Fn, attribute, cos, exp, float, fract, instanceIndex, instancedArray, mat3,
  mix, modelViewMatrix, normalLocal, positionViewDirection, positionGeometry, positionLocal, sin,
  smoothstep, texture, textureLoad, int, ivec2, uint, uniform, uniformArray, uv, varying, vec2, vec3, vec4,
} from 'three/tsl'
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js'

// Each instance draws the same tapered ribbon. Its position is the skinning root.
export function addFur(body: THREE.SkinnedMesh, flowMap: THREE.Texture = createFlowMap()) {
  const sampler = new MeshSurfaceSampler(body).build()
  const p = new THREE.Vector3(), n = new THREE.Vector3(), tex = new THREE.Vector2()
  const g = new THREE.InstancedBufferGeometry()
  // Keep the five joint streams plus the root, skin indices and profile
  // within WebGPU's baseline limit of eight vertex buffers.
  const data = new THREE.InstancedInterleavedBuffer(new Float32Array(count*18),18)
  function perHair(name:string, size:number, offset:number) {
    const attr = new THREE.InterleavedBufferAttribute(data,size,offset)
    g.setAttribute(name,attr)
    return attr
  }
  perHair('guideStyle',4,14)
  const position = perHair('position',3,0), normal = perHair('normal',3,3)
  const skin = new THREE.InstancedBufferAttribute(new Uint16Array(count*4),4)
  g.setAttribute('skinIndex',skin)
  const weight = perHair('skinWeight',4,6)
  const coords = perHair('uv',2,10), strand = perHair('strand',2,12)
  // Four texels per root: position/U, normal/length seed, tangent/V, clump/phase.
  const roots = new Float32Array(1024*256*4)
  const frame = createTailFrameSampler(), tangent = new THREE.Vector3()
  const clump = createClumpSampler()
  const joints = body.skeleton.bones.length-1
  let seed = 123
  function random() {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0
    return seed / 4294967296
  }
  Object.assign(sampler, {randomFunction: random})
  for (let i=0;i<count;i++) {
    sampler.sample(p,n,undefined,tex)
    const u = tex.x*joints, bone = Math.min(joints-1,Math.floor(u))
    position.setXYZ(i,p.x,p.y,p.z)
    normal.setXYZ(i,n.x,n.y,n.z)
    skin.setXYZW(i,bone,bone+1,0,0)
    weight.setXYZW(i,1-(u-bone),u-bone,0,0)
    frame(p,n,tex,tangent)
    coords.setXY(i,tex.x,tex.y)
    const r = random(), a = random()*6.2832
    strand.setXY(i,r,a)
    const offset = clump(p,n)
    roots.set([p.x,p.y,p.z,u, n.x,n.y,n.z,r,
      tangent.x,tangent.y,tangent.z,tex.y, offset.x,offset.y,offset.z,a],i*16)
  }
  const rest = new THREE.DataTexture(roots,1024,256,THREE.RGBAFormat,THREE.FloatType)
  rest.needsUpdate = true
  const maxSegments = 5
  const profile = [], indices = []
  for (let j=0; j<=maxSegments; j++) {
    profile.push(j,-1,j,1)
    const k = j*2
    if (j) indices.push(k-2,k-1,k,k,k-1,k+1)
  }
  g.setAttribute('profile',new THREE.Float32BufferAttribute(profile,2))
  g.setIndex(indices)
  const segments = uniform(3)
  const debug = uniform(0)
  const visualization = uniform(0)
  const lengthScale = uniform(.22)
  const nodes = Array.from({length:maxSegments},()=>instancedArray(count,'vec4'))
  const physics = {
    stiffness: uniform(150), damping: uniform(12), gravity: uniform(9.8),
    inertia: uniform(.75), wind: uniform(3)
  }
  // Positions stay in bind-local coordinates. Convert SI acceleration back
  // to local units once and remove the model scale from bone matrices below.
  const physical = {
    enabled: uniform(1), scale: uniform(1), frequencySquared: uniform(1),
    dampingRatio: uniform(.4), drag: uniform(1), windSpeed: uniform(1)
  }
  const grooming = {
    flow:uniform(.56), clumping:uniform(.44), frizz:uniform(.22),
    curl:uniform(.08), variation:uniform(.34)
  }
  const map = texture(flowMap)
  const clock = uniform(0)
  const matrices = body.skeleton.bones.map(()=>new THREE.Matrix4())
  const bones = uniformArray(matrices,'mat4' as const)
  const dt = uniform(0)
  const bindings = guideBindings(roots)
  const guidePositions = nodes.map(()=>instancedArray(guideCount,'vec4').setPBO(true))
  const deflections = nodes.map(()=>instancedArray(guideCount,'vec4').setPBO(true))
  const shapes = nodes.map(()=>instancedArray(count,'vec4'))

  function restShape(index:number, guideOnly = false) {
    const id = guideOnly ? instanceIndex.mul(guideStride) : instanceIndex
    const coord = ivec2(int(id.mod(256).mul(4)),int(id.div(256)))
    const root = textureLoad(rest,coord)
    const guide = textureLoad(rest,coord.add(ivec2(1,0)))
    const along = textureLoad(rest,coord.add(ivec2(2,0)))
    const bundle = textureLoad(rest,coord.add(ivec2(3,0)))
    const flow = map.sample(vec2(root.w.div(joints),along.w)).level(float(0)).rg.mul(2).sub(1)
    const across = guide.xyz.cross(along.xyz)
    const h = float(index+.5).div(segments)
    const hairLength = lengthScale.mul(guide.w.mul(2).sub(1).mul(grooming.variation.mul(.85)).add(1))
    const sweep = along.xyz.mul(flow.x).add(across.mul(flow.y))
      .mul(grooming.flow).mul(h.mul(.8).add(1.05))
    const curlAngle = h.mul(6.283185).add(along.w.mul(12.56637)).add(root.w)
    const curl = along.xyz.mul(cos(curlAngle)).add(across.mul(sin(curlAngle))).mul(grooming.curl)
    const phase = bundle.w.add(h.mul(guide.w.mul(14).add(4)))
    const fuzz = along.xyz.mul(sin(phase)).add(across.mul(cos(phase.mul(1.7)))).mul(grooming.frizz)
    const pull = bundle.xyz.div(hairLength.max(.1)).mul(h.add(.5)).mul(grooming.clumping).mul(1.7)
    // Segment rest directions drive both the static pose and the spring targets.
    const groom = guide.xyz.add(sweep).add(curl).add(fuzz).add(pull).toVar()
    return {root,groom,hairLength}
  }
  function skinRoot(root:THREE.Node<'vec4'>,groom:THREE.Node<'vec3'>) {
    const i = uint(root.w.min(joints-1))
    const left = bones.element(i), right = bones.element(i.add(1))
    const blend = root.w.sub(float(i))
    const point = vec4(root.xyz,1)
    const base = mix(left.mul(point).xyz,right.mul(point).xyz,blend)
    const axis = mix(mat3(left).mul(groom),mat3(right).mul(groom),blend).normalize().toVar()
    return {base,axis}
  }

  // Cache each strand's own curl, flow, clumping and length until edited.
  const bake = shapes.map((shape,index)=>Fn(()=>{
    const {groom,hairLength} = restShape(index)
    shape.element(instanceIndex).assign(vec4(groom,hairLength.div(segments)))
  })().compute(count))

  // WebGL 2 reads the preceding guide through a PBO texture, leaving four
  // transform feedback streams for the position, anchor, velocity and bend.
  const passes = guidePositions.map((node,index)=>{
    const velocities = instancedArray(guideCount,'vec4')
    const anchors = instancedArray(guideCount,'vec4')
    return Fn(()=>{
      const {root,groom,hairLength} = restShape(index,true)
      const {base,axis} = skinRoot(root,groom)
      const parent = (index ? guidePositions[index-1].element(instanceIndex).xyz : base).toVar()
      const state = node.element(instanceIndex)
      const speed = velocities.element(instanceIndex)
      const prev = anchors.element(instanceIndex)
      const len = hairLength.div(segments).toVar()
      const reset = dt.equal(0)
      const x = reset.select(axis.mul(len),state.xyz.sub(prev.xyz)).toVar()
      const v = reset.select(vec3(0),speed.xyz).toVar()
      const si = physical.enabled.equal(1)
      const travel = reset.select(vec3(0),parent.sub(prev.xyz)).mul(si.select(1,physics.inertia)).mul(.25).toVar()
      const gust = sin(clock.mul(2.4).add(root.w)).add(sin(clock.mul(4).add(root.y.mul(3))).mul(.35))
      const legacyForce = vec3(physics.wind.mul(gust),physics.gravity.negate(),0).mul(len).mul(5)
      const wind = physical.windSpeed.mul(gust)
      const acceleration = vec3(wind.mul(wind.abs()).mul(physical.drag),-gravity,0).div(physical.scale)
      const force = si.select(acceleration,legacyForce).toVar()
      const step = dt.mul(.25)
      const taper = float(index+1).div(segments).oneMinus().mul(3).add(.8)
      // k/m varies as L^-4 at fixed diameter. Series springs share total
      // compliance, with a stiffer root and a more flexible tip.
      const omega2 = physical.frequencySquared.mul(lengthScale.div(hairLength).pow(4))
        .mul(segments).mul(taper).toVar()
      const stiffness = si.select(omega2,physics.stiffness.mul(taper)).toVar()
      // Implicit spring/damper update stays bounded for short, stiff fibers.
      const denominator = omega2.sqrt().mul(physical.dampingRatio).mul(2).add(omega2.mul(step)).mul(step).add(1)
      const decay = si.select(float(1).div(denominator),exp(physics.damping.mul(step).negate())).toVar()
      for (let j=0; j<4; j++) {
        x.subAssign(travel)
        v.addAssign(force.add(axis.mul(len).sub(x).mul(stiffness)).mul(step))
        v.mulAssign(decay)
        x.addAssign(v.mul(step))
        const direction = x.length().lessThan(1e-7).select(axis,x.normalize()).toVar()
        x.assign(direction.mul(len))
        v.subAssign(direction.mul(v.dot(direction)))
      }
      prev.assign(vec4(parent,1))
      state.assign(vec4(parent.add(x),1))
      speed.assign(vec4(v,0))
      deflections[index].element(instanceIndex).assign(vec4(x.div(len).sub(axis),0))
    })().compute(guideCount)
  })

  // Interpolate only the change in direction. Reconstruct each visible hair
  // from its own skinned root with the original segment length.
  const follow = nodes.map((node,index)=>Fn(()=>{
    const coord = ivec2(int(instanceIndex.mod(256).mul(2)),int(instanceIndex.div(256)))
    const ids = textureLoad(bindings,coord)
    const weights = textureLoad(bindings,coord.add(ivec2(1,0)))
    const bends = deflections[index]
    const motion = bends.element(uint(ids.x)).xyz.mul(weights.x)
      .add(bends.element(uint(ids.y)).xyz.mul(weights.y))
      .add(bends.element(uint(ids.z)).xyz.mul(weights.z))
    const root = textureLoad(rest,coord.mul(ivec2(2,1)))
    const shape = shapes[index].element(instanceIndex)
    const {base,axis} = skinRoot(root,shape.xyz)
    const parent = index ? nodes[index-1].element(instanceIndex).xyz : base
    const direction = axis.add(motion).toVar()
    const unit = direction.length().lessThan(1e-6).select(axis,direction.normalize())
    node.element(instanceIndex).assign(vec4(parent.add(unit.mul(shape.w)),1))
  })().compute(count))

  const uniforms = {
    lengthScale, clock,
    coat:uniform(new THREE.Color()), band:uniform(new THREE.Color()), tip:uniform(new THREE.Color())
  }
  const {coat,band,tip} = uniforms
  const {lighting, lightDirection, visibility, setAngle, renderShadow, resizeLight} = createLighting(physical.scale)
  function material(hair:boolean) {
    const m = new THREE.MeshBasicNodeMaterial({side:hair ? THREE.DoubleSide : THREE.FrontSide})
    const style = attribute('guideStyle','vec4')
    const profile = attribute('profile','vec2')
    const strand = attribute('strand','vec2')
    const h = hair ? profile.x.div(segments) : float(0)
    const a = strand.y
    const p = positionGeometry
    const view = mat3(modelViewMatrix).mul(float(1).div(physical.scale))
    const N = view.mul(normalLocal).normalize()
    let highlight: THREE.Node<'float'> = float(0)
    if (hair) {
      const points = nodes.map(node=>node.toAttribute().xyz)
      let center = positionLocal.xyz
      let previous = positionLocal.xyz
      for (let j=0; j<maxSegments; j++) {
        previous = profile.x.greaterThan(j+1).select(points[j],previous)
        center = profile.x.greaterThan(j).select(points[j],center)
      }
      const tangent = profile.x.equal(0).select(points[0].sub(positionLocal),center.sub(previous))
      // A cylindrical fiber reflects most strongly when the half vector is
      // perpendicular to its tangent. Use the deformed segment, not the skin normal.
      const T = view.mul(tangent).normalize()
      const H = lightDirection.add(positionViewDirection).normalize()
      const cosine = T.dot(H)
      const exponent = mix(float(96),float(5),lighting.roughness)
      highlight = cosine.mul(cosine).oneMinus().max(0).pow(exponent)
        .mul(lighting.sheen).mul(h.mul(.8).add(.2))
      const d = view.mul(tangent).xy
      const normalRadius = mix(h.oneMinus().mul(.0068).add(.0002),float(.012),debug)
      const radius = mix(normalRadius,style.w,visualization)
      const width = vec2(d.y.negate(),d.x).div(d.length().max(.00001)).mul(profile.y).mul(radius)
      const ribbon = center.add(view.transpose().mul(vec3(width,0)))
      m.positionNode = visualization.equal(1).and(style.w.equal(0)).select(vec3(0),ribbon)
    }
    const brightness = hair ? h.mul(1.05).add(.38).mul(fract(a.mul(15)).mul(.56).add(.67)) : float(.42)
    const t = uv().x.add(sin(p.y.mul(11).add(p.z.mul(8))).mul(.008)).add(hair ? cos(a).mul(.014) : 0)
    const stripe = smoothstep(.1,.48,cos(t.mul(31.4)))
    const color = mix(mix(coat,band,stripe),tip,smoothstep(.817,.846,t))
    const diffuse = N.dot(lightDirection).max(0)
    const rim = N.z.abs().oneMinus().max(0).pow(3)
    const lit = visibility()
    const ambient = varying(color.mul(brightness).mul(rim.mul(.46).add(.46))
      .add(vec3(1,.82,.63).mul(rim).mul(.14).mul(h)))
    const direct = varying(color.mul(brightness).mul(diffuse).mul(1.14))
    const shine = varying(mix(color,vec3(1,.9,.76),.58).mul(highlight).mul(diffuse).mul(.85))
    m.colorNode = ambient.add(direct.add(shine).mul(lit))
    if (hair) {
      const level = varying(profile.x)
      const joint = fract(level.add(.5)).sub(.5).abs().lessThan(.095)
      const line = mix(vec3(.01,.12,.15),vec3(.01,.8,.7),level.div(segments))
      const diagnostic = varying(style.xyz.mul(h.mul(.42).add(.58)))
      const overlay = mix(line,diagnostic,visualization)
      const marked = debug.equal(1).and(joint).select(vec3(1,.8,.08),overlay)
      m.colorNode = mix(m.colorNode,marked,debug.max(visualization))
    } else {
      m.colorNode = mix(m.colorNode,vec3(.04,.05,.065).mul(diffuse.add(.55)),visualization)
    }
    return m
  }
  if (!Array.isArray(body.material)) body.material.dispose()
  body.material = material(false)
  const fur = new THREE.SkinnedMesh(g,material(true))
  body.add(fur)
  fur.bind(body.skeleton,body.bindMatrix)
  fur.frustumCulled = false
  const guideView = createGuideView(fur,bindings)
  let mode = 'normal'
  let lastShape = ''
  function step(renderer:THREE.WebGPURenderer, delta:number) {
    body.updateMatrixWorld(true)
    body.skeleton.update()
    matrices.forEach((m,i)=>m.fromArray(body.skeleton.boneMatrices!,i*16).premultiply(body.bindMatrixInverse))
    dt.value = delta
    const key = [segments.value,lengthScale.value,flowMap.version,...Object.values(grooming).map(u=>u.value)].join(',')
    if (key !== lastShape) {
      renderer.compute(bake.slice(0,segments.value))
      lastShape = key
    }
    renderer.compute(passes.slice(0,segments.value))
    renderer.compute(follow.slice(0,segments.value))
  }
  let density = 85
  function setDensity(percent:number){
    density = percent
    g.instanceCount = mode==='guides' || mode==='links' ? count :
      Math.round((debug.value && mode==='normal' ? 800 : count)*percent/100)
  }
  function configure(links:number, wire:boolean, inspect:boolean, display:string) {
    if (mode!==display) {
      mode = display
      guideView.paint(mode)
      visualization.value = Number(mode!=='normal')
    }
    segments.value = links
    g.setDrawRange(0,links*6)
    if (fur.material.wireframe !== wire) {
      fur.material.wireframe = wire
      fur.material.needsUpdate = true
    }
    debug.value = Number(inspect)
    setDensity(density)
  }
  function drawShadows(renderer:THREE.WebGPURenderer, scene:THREE.Scene) {
    if (lighting.shadow.value > 0) renderShadow(renderer,scene,body,fur)
  }
  return {fur, guideView, uniforms, physics, physical, resizeLight, grooming, lighting, setAngle, drawShadows, step, setDensity, configure}
}
