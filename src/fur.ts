import * as THREE from 'three/webgpu'
import {
  Fn, attribute, cos, exp, float, fract, instanceIndex, instancedArray, mat3,
  mix, modelViewMatrix, normalLocal, positionGeometry, positionLocal, sin,
  smoothstep, uint, uniform, uniformArray, uv, varying, vec2, vec3, vec4,
} from 'three/tsl'
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js'

const count = 65000

// Each instance draws the same tapered ribbon. Its position is the skinning root.
export function addFur(body: THREE.SkinnedMesh) {
  const sampler = new MeshSurfaceSampler(body).build()
  const p = new THREE.Vector3(), n = new THREE.Vector3(), tex = new THREE.Vector2()
  const g = new THREE.InstancedBufferGeometry()
  function perHair(name:string, size:number, array: Float32Array | Uint16Array = new Float32Array(count*size)) {
    const attr = new THREE.InstancedBufferAttribute(array,size)
    g.setAttribute(name,attr)
    return attr
  }
  const position = perHair('position',3), normal = perHair('normal',3)
  const skin = perHair('skinIndex',4,new Uint16Array(count*4)), weight = perHair('skinWeight',4)
  const coords = perHair('uv',2), strand = perHair('strand',2)
  const roots = new Float32Array(count*4)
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
    coords.setXY(i,tex.x,tex.y)
    strand.setXY(i,random(),random()*6.2832)
    p.toArray(roots,i*4)
    roots[i*4+3] = u
  }
  g.setAttribute('profile',new THREE.Float32BufferAttribute([0,-1,0,1,.55,-.65,.55,.65,1,0],2))
  g.setIndex([0,1,2,2,1,3,2,3,4])

  // Transform feedback can only update the current instance. Keep the input
  // and its lagged position in independent vec4 streams, with no scatter writes.
  const rest = instancedArray(roots,'vec4')
  const history = instancedArray(count,'vec4')
  const matrices = body.skeleton.bones.map(()=>new THREE.Matrix4())
  const bones = uniformArray(matrices,'mat4' as const)
  const dt = uniform(0)
  const simulate = Fn(()=>{
    const root = rest.element(instanceIndex)
    const state = history.element(instanceIndex)
    const i = uint(root.w.min(joints-1))
    const point = vec4(root.xyz,1)
    const target = mix(
      bones.element(i).mul(point).xyz,
      bones.element(i.add(1)).mul(point).xyz,
      root.w.sub(float(i))
    ).toVar()
    // Exponential follow. A zero time step initializes both backends at rest.
    const retention = dt.equal(0).select(0,exp(dt.mul(-10)))
    state.assign(vec4(mix(target,state.xyz,retention),1))
  })().compute(count)

  const uniforms = {
    lengthScale:uniform(0.22), clock:uniform(0),
    coat:uniform(new THREE.Color()), band:uniform(new THREE.Color()), tip:uniform(new THREE.Color())
  }
  const {lengthScale,clock,coat,band,tip} = uniforms
  function material(hair:boolean) {
    const m = new THREE.MeshBasicNodeMaterial({side:hair ? THREE.DoubleSide : THREE.FrontSide})
    const profile = attribute('profile','vec2')
    const strand = attribute('strand','vec2')
    const h = hair ? profile.x : float(0)
    const a = strand.y
    const p = positionGeometry
    const view = mat3(modelViewMatrix)
    const N = view.mul(normalLocal).normalize()
    if (hair) {
      const jitter = vec3(cos(a),sin(a),sin(a.mul(3)))
      const wind = sin(clock.mul(2).add(uv().x.mul(12))).mul(.09)
      const flow = vec3(sin(p.y.mul(8).add(p.x.mul(5))).mul(.26).add(wind),-.38,cos(p.x.mul(9)).mul(.16))
      const dir = N.add(view.mul(flow.add(jitter.mul(.31)))).normalize()
      const len = lengthScale.mul(strand.x.mul(.55).add(.56))
      const lag = history.toAttribute().xyz.sub(positionLocal)
      const bend = view.mul(lag.mul(3.5).add(vec3(0,-.28,0)))
      const d = dir.add(bend.mul(h).mul(2)).xy
      const width = vec2(d.y.negate(),d.x).div(d.length().max(.001)).mul(profile.y).mul(.007)
      const offset = dir.add(bend.mul(h)).mul(len).mul(h).add(vec3(width,0))
      m.positionNode = positionLocal.add(view.transpose().mul(offset))
    }
    const brightness = hair ? h.mul(1.05).add(.38).mul(fract(a.mul(15)).mul(.56).add(.67)) : float(.42)
    const t = uv().x.add(sin(p.y.mul(11).add(p.z.mul(8))).mul(.008)).add(hair ? cos(a).mul(.014) : 0)
    const stripe = smoothstep(.1,.48,cos(t.mul(31.4)))
    const color = mix(mix(coat,band,stripe),tip,smoothstep(.817,.846,t))
    const diffuse = N.dot(vec3(-.55,.78,.42).normalize()).max(0)
    const rim = N.z.abs().oneMinus().max(0).pow(3)
    m.colorNode = varying(color.mul(brightness).mul(diffuse.mul(1.14).add(.46).add(rim.mul(.46)))
      .add(vec3(1,.82,.63).mul(rim).mul(.14).mul(h)))
    return m
  }
  if (!Array.isArray(body.material)) body.material.dispose()
  body.material = material(false)
  const fur = new THREE.SkinnedMesh(g,material(true))
  body.add(fur)
  fur.bind(body.skeleton,body.bindMatrix)
  fur.frustumCulled = false
  function step(renderer:THREE.WebGPURenderer, delta:number) {
    body.updateMatrixWorld(true)
    body.skeleton.update()
    matrices.forEach((m,i)=>m.fromArray(body.skeleton.boneMatrices!,i*16))
    dt.value = delta
    renderer.compute(simulate)
  }
  return {fur, uniforms, step, setDensity(percent:number){
    g.instanceCount = Math.round(count*percent/100)
  }}
}
