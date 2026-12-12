import * as THREE from 'three/webgpu'

// Linear RG: 0.5 is neutral. Red follows increasing U, green increasing V.
// An externally painted flow texture can use the same encoding.
export function createFlowMap() {
  const size = 128
  const pixels = new Uint8Array(size*size*4)
  for(let y=0; y<size; y++) {
    for(let x=0; x<size; x++) {
      const u = (x+.5)/size, angle = (y+.5)*Math.PI*2/size
      const sweep = .2*Math.sin(angle*3+u*19)+.09*Math.cos(angle*5-u*32)
      const end = Math.min(1,Math.min(u,1-u)*25)
      pixels.set([128+Math.round(125*end),128+Math.round(127*sweep*end),0,255],4*(y*size+x))
    }
  }
  const map = new THREE.DataTexture(pixels,size,size)
  map.minFilter = map.magFilter = THREE.LinearFilter
  map.wrapT = THREE.RepeatWrapping
  map.needsUpdate = true
  return map
}

// Choose stable clump centers on the bind-pose surface. A local search avoids
// comparing all 65,000 roots with every center. Coordinates cross UV seams.
export function createClumpSampler() {
  const cell = .14
  const bins = new Map<number,THREE.Vector3[]>()
  const key = (x:number,y:number,z:number)=>x+64*y+4096*z
  const offset = new THREE.Vector3()
  return (p:THREE.Vector3,n:THREE.Vector3)=>{
    const x = Math.floor(p.x/cell), y = Math.floor(p.y/cell), z = Math.floor(p.z/cell)
    let nearest = p, distance = cell*cell
    for(let i=x-1;i<=x+1;i++) for(let j=y-1;j<=y+1;j++) for(let k=z-1;k<=z+1;k++) {
      const bin = bins.get(key(i,j,k))
      if (!bin) continue
      for(const guide of bin) {
        const d = guide.distanceToSquared(p)
        if(d<distance) { distance = d; nearest = guide }
      }
    }
    if (distance > .095**2) {
      const id = key(x,y,z)
      if (!bins.has(id)) bins.set(id,[])
      bins.get(id)!.push(p.clone())
      nearest = p
    }
    return offset.subVectors(nearest,p).projectOnPlane(n)
  }
}
