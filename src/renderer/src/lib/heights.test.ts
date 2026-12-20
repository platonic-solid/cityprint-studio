import { describe, expect, it } from 'vitest'
import { heightProviderFor } from './heights'

const toronto = { west: -79.42, south: 43.66, east: -79.39, north: 43.68 }
const manhattan = { west: -74.0, south: 40.75, east: -73.97, north: 40.77 }
const mississauga = { west: -79.78, south: 43.54, east: -79.7, north: 43.58 }

describe('height provider selection', () => {
  it('uses Toronto massing automatically inside Toronto', () => {
    expect(heightProviderFor('auto', toronto)).toBe('toronto')
    expect(heightProviderFor('auto', toronto, true)).toBe('lidar')
  })

  it('keeps auto on OSM outside Toronto to avoid surprise tile downloads', () => {
    expect(heightProviderFor('auto', mississauga)).toBe('lidar')
    expect(heightProviderFor('auto', manhattan)).toBe('osm')
  })

  it('honours explicit sources', () => {
    expect(heightProviderFor('osm', toronto)).toBe('osm')
    expect(heightProviderFor('toronto', manhattan)).toBe('toronto')
    expect(heightProviderFor('microsoft', toronto)).toBe('microsoft')
    expect(heightProviderFor('lidar', toronto)).toBe('lidar')
  })
})
