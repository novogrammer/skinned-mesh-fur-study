import * as THREE from 'three'
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js'

const count = 65000

// The tail's U coordinate is also its normalized distance along the bone chain.
export function addFur(body: THREE.SkinnedMesh) {
  const sampler = new MeshSurfaceSampler(body).build()
  const p = new THREE.Vector3(), n = new THREE.Vector3(), uv = new THREE.Vector2()
  const g = new THREE.BufferGeometry()
  function attribute(name:string, size:number) {
    const attr = new THREE.BufferAttribute(new Float32Array(count*5*size),size)
    g.setAttribute(name,attr)
    return attr
  }
  const position = attribute('position',3), normal = attribute('normal',3)
  const skin = attribute('skinIndex',4), weight = attribute('skinWeight',4)
  const coords = attribute('uv',2), strand = attribute('strand',4)
  const index = new Uint32Array(count*9)
  const joints = body.skeleton.bones.length-1
  const profile = [[0,-1],[0,1],[0.55,-0.65],[0.55,0.65],[1,0]]
  let seed = 123
  function random() {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0
    return seed / 4294967296
  }
  Object.assign(sampler, {randomFunction: random})
  for (let i=0;i<count;i++) {
    sampler.sample(p,n,undefined,uv)
    const u = uv.x*joints, bone = Math.min(joints-1,Math.floor(u))
    const variation = random(), angle = random()*6.2832
    const k = i*5
    profile.forEach(([height,width],j) => {
      position.setXYZ(k+j,p.x,p.y,p.z)
      normal.setXYZ(k+j,n.x,n.y,n.z)
      skin.setXYZW(k+j,bone,bone+1,0,0)
      weight.setXYZW(k+j,1-(u-bone),u-bone,0,0)
      coords.setXY(k+j,uv.x,uv.y)
      strand.setXYZW(k+j,height,width,variation,angle)
    })
    index.set([k,k+1,k+2,k+2,k+1,k+3,k+2,k+3,k+4],i*9)
  }
  g.setIndex(new THREE.BufferAttribute(index,1))
  const uniforms = {
    lengthScale:{value:0.22}, clock:{value:0},
    coat:{value:new THREE.Color()}, band:{value:new THREE.Color()}, tip:{value:new THREE.Color()}
  }
  function material(hair:boolean) {
    return new THREE.ShaderMaterial({
      uniforms, defines: hair ? {HAIR:1} : {},
      side:hair ? THREE.DoubleSide : THREE.FrontSide,
      vertexShader: `
        #include <skinning_pars_vertex>
        #ifdef HAIR
          attribute vec4 strand;
        #endif
        uniform float lengthScale, clock;
        uniform vec3 coat, band, tip;
        varying vec3 shade;
        void main(){
          vec3 transformed = position;
          vec3 objectNormal = normal;
          #include <skinbase_vertex>
          #include <skinnormal_vertex>
          #include <skinning_vertex>
          vec3 N = normalize(normalMatrix*objectNormal);
          vec3 root = (modelViewMatrix*vec4(transformed,1.)).xyz;
          float t = uv.x + .008*sin(position.y*11.+position.z*8.);
          float h = 0.;
          float brightness = .42;
          #ifdef HAIR
            h = strand.x;
            float r = strand.z;
            float a = strand.w;
            t += .014*cos(a);
            vec3 jitter = vec3(cos(a),sin(a),sin(3.*a));
            vec3 flow = vec3(.26*sin(8.*position.y+position.x*5.),-.38,.16*cos(position.x*9.));
            flow.x += .09*sin(clock*2.+uv.x*12.);
            vec3 dir = normalize(N + mat3(modelViewMatrix)*(flow+.31*jitter));
            float len = lengthScale*(.56+.55*r);
            vec3 bend = vec3(0.,-.28,0.);
            root += len*h*(dir+bend*h);
            // Widen the ribbon perpendicular to its projected direction.
            vec2 d = (dir+bend*2.*h).xy;
            root.xy += vec2(-d.y,d.x)/max(.001,length(d))*strand.y*.007;
            brightness = (.38+1.05*h)*(.67+.56*fract(a*15.));
          #endif
          float stripe = smoothstep(.1,.48,cos(t*31.4));
          vec3 color = mix(coat,band,stripe);
          color = mix(color,tip,smoothstep(.817,.846,t));
          float diffuse = max(0.,dot(N,normalize(vec3(-.55,.78,.42))));
          float rim = pow(1.-abs(N.z),3.);
          shade = color*brightness*(.46+1.14*diffuse+.46*rim)
                + vec3(1.,.82,.63)*rim*.14*h;
          gl_Position = projectionMatrix*vec4(root,1.);
        }`,
      fragmentShader: `
        varying vec3 shade;
        void main(){
          gl_FragColor = vec4(shade,1.);
          #include <colorspace_fragment>
        }`
    })
  }
  if (!Array.isArray(body.material)) body.material.dispose()
  body.material = material(false)
  const fur = new THREE.SkinnedMesh(g,material(true))
  body.add(fur)
  fur.bind(body.skeleton,body.bindMatrix)
  fur.frustumCulled = false
  return {fur, uniforms, setDensity(percent:number){
    g.setDrawRange(0,Math.round(count*percent/100)*9)
  }}
}
