import * as THREE from 'three/webgpu'

const V = THREE.Vector3
const path = new THREE.CatmullRomCurve3([
  new V(-0.86,-1.62,0), new V(-0.15,-1.5,0.16), new V(0.67,-1.04,0.12),
  new V(0.76,-0.42,0), new V(0.15,0.15,-0.1), new V(-0.55,0.68,0),
  new V(-0.56,1.35,0.1), new V(-0.04,1.78,0.1), new V(0.65,1.72,0),
])
export const tailLength = path.getLength()
const joints = 14
const sides = 64
const steps = 160

export function createTail() {
  const bones = Array.from({length:joints+1}, () => new THREE.Bone())
  bones.forEach((bone,i) => {
    bone.position.copy(path.getPointAt(i/joints))
    if (i) {
      bone.position.sub(path.getPointAt((i-1)/joints))
      bones[i-1].add(bone)
    }
  })
  const positions = [], weights = [], indices = [], triangles = [], uv = []
  const axis = new V(0,0,1)
  for (let i=0; i<=steps; i++) {
    const t = i/steps
    const tangent = path.getTangentAt(t)
    const side = new V().crossVectors(tangent,axis).normalize()
    const front = new V().crossVectors(side,tangent)
    const center = path.getPointAt(t)
    const cap = Math.min(1, Math.min(t,1-t)/0.055)
    const radius = (0.29+0.085*Math.sin(Math.PI*t)) * Math.sqrt(cap*(2-cap))
    const joint = Math.min(joints-1,Math.floor(t*joints))
    const blend = t*joints-joint
    for (let j=0; j<sides; j++) {
      const a = j*2*Math.PI/sides
      const p = center.clone().addScaledVector(side,radius*Math.cos(a))
        .addScaledVector(front,radius*Math.sin(a))
      positions.push(...p.toArray())
      uv.push(t, j/sides)
      indices.push(joint,joint+1,0,0)
      weights.push(1-blend,blend,0,0)
      if (i) {
        const k = i*sides+j, next = i*sides+(j+1)%sides
        triangles.push(k-sides,k,next-sides, k,next,next-sides)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setIndex(triangles)
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2))
  g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(indices,4))
  g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4))
  g.computeVertexNormals()
  // All vertices in each end ring coincide.
  const normals = g.getAttribute('normal')
  for (const end of [0,1]) {
    const n = path.getTangentAt(end).multiplyScalar(end ? 1 : -1)
    for (let j=0;j<sides;j++) normals.setXYZ(end*steps*sides+j,n.x,n.y,n.z)
  }
  const mesh = new THREE.SkinnedMesh(g,new THREE.MeshBasicMaterial())
  mesh.add(bones[0])
  mesh.bind(new THREE.Skeleton(bones))
  mesh.frustumCulled = false
  function animate(time:number) {
    bones.forEach((bone,i) => {
      bone.rotation.z = 0.048*Math.sin(time*1.65-i*0.55)
      bone.rotation.y = 0.052*Math.sin(time*1.3-i*0.45)
    })
  }
  return {mesh,animate}
}

// Interpolate the same frames used to build the mesh. Recover V from the
// radial vector so triangles spanning the UV seam do not sample across the tail.
export function createTailFrameSampler() {
  const frames = Array.from({length:steps+1},(_,i)=>({
    center:path.getPointAt(i/steps), tangent:path.getTangentAt(i/steps)
  }))
  const radial = new V(), side = new V(), front = new V(), z = new V(0,0,1)
  return (p:THREE.Vector3,n:THREE.Vector3,uv:THREE.Vector2,tangent:THREE.Vector3)=>{
    const u = uv.x*steps, i = Math.min(steps-1,Math.floor(u))
    const a = frames[i], b = frames[i+1]
    tangent.lerpVectors(a.tangent,b.tangent,u-i).normalize()
    radial.lerpVectors(a.center,b.center,u-i).sub(p).negate()
    side.crossVectors(tangent,z).normalize()
    front.crossVectors(side,tangent)
    uv.y = THREE.MathUtils.euclideanModulo(Math.atan2(radial.dot(front),radial.dot(side))/(2*Math.PI),1)
    tangent.projectOnPlane(n)
    if (tangent.lengthSq()<1e-8) tangent.copy(side).projectOnPlane(n)
    tangent.normalize()
  }
}
