import { describe, expect, it } from 'vitest'
import { fetchTorontoMassing } from './torontoMassing'

describe('Toronto massing provider', () => {
  it('skips areas outside Toronto without downloading anything', async () => {
    const result = await fetchTorontoMassing({ west: -74.02, south: 40.7, east: -73.96, north: 40.76 })
    expect(result.skipped).toBe(true)
    expect(result.count).toBe(0)
    expect(result.points).toEqual([])
    expect(result.source).toBe('none')
  })
})
