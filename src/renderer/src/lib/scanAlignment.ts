export interface Point2 {
  x: number
  z: number
}

export interface ScanTransform {
  scale: number
  rotationDeg: number
  offsetX: number
  offsetZ: number
}

/** Solve the 2D similarity from two scan points (source units) to two model points (mm). */
export function solveScanAlignment(scanPoints: Point2[], mapPoints: Point2[]): ScanTransform | null {
  if (scanPoints.length < 2 || mapPoints.length < 2) return null
  const [s0, s1] = scanPoints
  const [m0, m1] = mapPoints
  const sx = s1.x - s0.x
  const sz = s1.z - s0.z
  const mx = m1.x - m0.x
  const mz = m1.z - m0.z
  const scanLength = Math.hypot(sx, sz)
  const mapLength = Math.hypot(mx, mz)
  if (scanLength < 1e-6 || mapLength < 1e-6) return null
  const scale = mapLength / scanLength
  if (!Number.isFinite(scale) || scale <= 0) return null
  const scanAngle = Math.atan2(sz, sx)
  const mapAngle = Math.atan2(mz, mx)
  const theta = scanAngle - mapAngle
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  // Three.js rotation.y maps local (x,z) to (c*x + s*z, -s*x + c*z).
  const tx = scale * s0.x
  const tz = scale * s0.z
  const rx = c * tx + s * tz
  const rz = -s * tx + c * tz
  let rotationDeg = (theta * 180) / Math.PI
  while (rotationDeg > 180) rotationDeg -= 360
  while (rotationDeg < -180) rotationDeg += 360
  return {
    scale: Math.max(0.001, Math.min(100, scale)),
    rotationDeg,
    offsetX: m0.x - rx,
    offsetZ: m0.z - rz
  }
}
