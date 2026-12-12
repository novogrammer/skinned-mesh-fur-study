// SI units. One straight circular cantilever approximates each guide.
// Expose its lumped mass, tip stiffness and viscous damping for inspection.
export const gravity = 9.80665
export const motionReferenceLength = 0.62
export const airDensity = 1.225
export const dragCoefficient = 1.2

export function fiberProperties(length:number, diameter:number, density:number, young:number, ratio:number) {
  const mass = density*Math.PI*diameter**2/4*length
  const stiffness = 3*young*Math.PI*diameter**4/(64*length**3)
  const damping = 2*ratio*Math.sqrt(stiffness*mass)
  const drag = .5*airDensity*dragCoefficient*diameter*length/mass
  return {mass,stiffness,damping,drag}
}
