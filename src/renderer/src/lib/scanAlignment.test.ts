import { describe, expect, it } from 'vitest'
import { solveScanAlignment } from './scanAlignment'

describe('two-point scan alignment', () => {
  it('solves translation and scale on a shared axis', () => {
    const result = solveScanAlignment([{ x: 0, z: 0 }, { x: 10, z: 0 }], [{ x: 5, z: 7 }, { x: 25, z: 7 }])
    expect(result).not.toBeNull()
    expect(result!.scale).toBeCloseTo(2)
    expect(result!.rotationDeg).toBeCloseTo(0)
    expect(result!.offsetX).toBeCloseTo(5)
    expect(result!.offsetZ).toBeCloseTo(7)
  })

  it('solves a quarter-turn', () => {
    const result = solveScanAlignment([{ x: 0, z: 0 }, { x: 10, z: 0 }], [{ x: 0, z: 0 }, { x: 0, z: 10 }])
    expect(result).not.toBeNull()
    expect(result!.scale).toBeCloseTo(1)
    expect(result!.rotationDeg).toBeCloseTo(-90)
    expect(result!.offsetX).toBeCloseTo(0)
    expect(result!.offsetZ).toBeCloseTo(0)
  })

  it('rejects coincident points', () => {
    expect(solveScanAlignment([{ x: 0, z: 0 }, { x: 0, z: 0 }], [{ x: 0, z: 0 }, { x: 10, z: 0 }])).toBeNull()
  })
})
