import * as THREE from 'three/webgpu'

// Spread guides throughout the draw order so low densities and the node
// inspector also show interpolated strands. Sample order is deterministic.
export const guideCount = 2048
export const strandCount = 65000
export const guideStride = Math.floor(strandCount/guideCount)

export function guideBindings(roots:Float32Array) {
  const bins = new Map<number,number[]>()
  const cell = .17
  const key = (x:number,y:number,z:number)=>x+64*y+4096*z
  const data = new Float32Array(512*256*4)
  for (let i=0;i<guideCount;i++) {
    const k = i*guideStride*16
    const id = key(Math.floor(roots[k]/cell),Math.floor(roots[k+1]/cell),Math.floor(roots[k+2]/cell))
    if (!bins.has(id)) bins.set(id,[])
    bins.get(id)!.push(i)
  }
  function bind(i:number) {
    const own = i/guideStride
    if (Number.isInteger(own) && own<guideCount) {
      data.set([own,own,own,0,1,0,0,0],i*8)
      return
    }
    const k = 16*i
    const x = Math.floor(roots[k]/cell), y = Math.floor(roots[k+1]/cell), z = Math.floor(roots[k+2]/cell)
    let a=0,b=0,c=0, da=Infinity,db=Infinity,dc=Infinity
    function visit(index:number) {
      const j = index*guideStride*16
      const separation = (roots[k]-roots[j])**2+(roots[k+1]-roots[j+1])**2+(roots[k+2]-roots[j+2])**2
      // Prefer matching normals on tight bends and around the end caps.
      const d = separation + .012*((roots[k+4]-roots[j+4])**2+
        (roots[k+5]-roots[j+5])**2+(roots[k+6]-roots[j+6])**2)
      if (d>=dc) return
      if(d<da) { c=b; dc=db; b=a; db=da; a=index; da=d }
      else if(d<db) { c=b; dc=db; b=index; db=d }
      else { c=index; dc=d }
    }
    for(let u=x-1;u<=x+1;u++) for(let v=y-1;v<=y+1;v++) for(let w=z-1;w<=z+1;w++) {
      const bin = bins.get(key(u,v,w))
      if(bin) for(const index of bin) visit(index)
    }
    if(dc>cell*cell) {
      da=db=dc=Infinity
      for(let j=0;j<guideCount;j++) visit(j)
    }
    const wa=1/(da+.0001), wb=1/(db+.0001), wc=1/(dc+.0001), sum=wa+wb+wc
    data.set([a,b,c,0,wa/sum,wb/sum,wc/sum,0],i*8)
  }
  for(let i=0;i<strandCount;i++) bind(i)
  const map = new THREE.DataTexture(data,512,256,THREE.RGBAFormat,THREE.FloatType)
  map.needsUpdate = true
  return map
}
