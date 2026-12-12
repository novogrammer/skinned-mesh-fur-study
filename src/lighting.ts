import * as THREE from 'three/webgpu'
import {
  cameraViewMatrix, float, mat3, positionWorld, smoothstep, texture, uniform, vec2, vec4,
} from 'three/tsl'

export function createLighting(scale: THREE.Node<'float'> & {value:number}) {
  const lighting = {
    sheen: uniform(.52), roughness: uniform(.45), shadow: uniform(.65)
  }
  const size = 1024, span = 6
  const depth = new THREE.DepthTexture(size,size)
  const target = new THREE.RenderTarget(size,size,{depthTexture:depth})
  const camera = new THREE.OrthographicCamera(-span/2,span/2,span/2,-span/2,1,9)
  const light = uniform(new THREE.Vector3())
  const lightView = uniform(camera.matrixWorldInverse)
  function setAngle(degrees:number) {
    const angle = THREE.MathUtils.degToRad(degrees)
    light.value.set(Math.sin(angle),1.1,Math.cos(angle)).normalize()
    resizeLight()
  }
  function resizeLight() {
    const s = scale.value
    camera.left = camera.bottom = -span*s/2
    camera.right = camera.top = span*s/2
    camera.near = s
    camera.far = 9*s
    camera.updateProjectionMatrix()
    camera.position.copy(light.value).multiplyScalar(5*s)
    camera.lookAt(0,0,0)
    camera.updateMatrixWorld()
  }
  setAngle(-52)

  const lightDirection = mat3(cameraViewMatrix).mul(light)
  const depthMap = texture(depth)
  function visibility() {
    // TSL render-target UVs start at the top left on both backends.
    const local = lightView.mul(vec4(positionWorld,1)).xyz.div(scale)
    const uv = local.xy.mul(vec2(1/span,-1/span)).add(.5)
    const distance = local.z.negate().sub(1)
    let blocked: THREE.Node<'float'> = float(0)
    for (const x of [-.5,.5]) for (const y of [-.5,.5]) {
      const sample = depthMap.sample(uv.add(vec2(x/size,y/size))).r
      const gap = distance.sub(sample.mul(8))
      // Fade in absorption across the outer fibers instead of a binary cut.
      blocked = blocked.add(smoothstep(.009,.15,gap))
    }
    return blocked.mul(.25).mul(lighting.shadow).oneMinus()
  }

  // Reuse the exact skinned ribbon positions, facing the light during this pass.
  const skinDepth = new THREE.MeshBasicNodeMaterial({colorWrite:false})
  const hairDepth = new THREE.MeshBasicNodeMaterial({colorWrite:false,side:THREE.DoubleSide})
  function renderShadow(renderer:THREE.WebGPURenderer,scene:THREE.Scene,
    body:THREE.SkinnedMesh,fur:THREE.SkinnedMesh<THREE.InstancedBufferGeometry,THREE.MeshBasicNodeMaterial>) {
    const skin = body.material, hair = fur.material
    const previous = renderer.getRenderTarget()
    hairDepth.positionNode = hair.positionNode
    try {
      body.material = skinDepth
      fur.material = hairDepth
      renderer.setRenderTarget(target)
      renderer.render(scene,camera)
    } finally {
      renderer.setRenderTarget(previous)
      body.material = skin
      fur.material = hair
    }
  }
  return {lighting, lightDirection, visibility, setAngle, renderShadow, resizeLight}
}
