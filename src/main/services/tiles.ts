import { protocol, net } from 'electron'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { getCacheRoot } from './runtime'
import { USER_AGENT } from './http'

type Provider = 'streets' | 'satellite'

const PROVIDERS: Record<Provider, { url: (z: number, x: number, y: number) => string; ext: string; contentType: string }> = {
  streets: {
    url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
    ext: 'png',
    contentType: 'image/png'
  },
  satellite: {
    url: (z, x, y) =>
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
    ext: 'jpg',
    contentType: 'image/jpeg'
  }
}

export function registerTileScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'cityprint',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ])
}

async function loadTile(provider: Provider, z: number, x: number, y: number): Promise<Response> {
  const info = PROVIDERS[provider]
  const max = 2 ** z
  if (!info || !Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 1 || z > 19 || x < 0 || y < 0 || x >= max || y >= max) {
    return new Response('Invalid tile', { status: 400 })
  }
  const cacheFile = path.join(getCacheRoot(), 'tiles', provider, String(z), String(x), `${y}.${info.ext}`)
  try {
    const cached = await readFile(cacheFile)
    return new Response(cached, {
      status: 200,
      headers: { 'Content-Type': info.contentType, 'Cache-Control': 'public, max-age=604800' }
    })
  } catch {
    // Fetch and cache below.
  }

  try {
    const response = await net.fetch(info.url(z, x, y), {
      headers: {
        'User-Agent': USER_AGENT,
        Referer: 'https://github.com/platonic-solid/cityprint-studio/',
        Accept: 'image/avif,image/webp,image/png,image/*,*/*;q=0.8'
      }
    })
    if (!response.ok) return new Response('Tile unavailable', { status: response.status })
    const data = Buffer.from(await response.arrayBuffer())
    await mkdir(path.dirname(cacheFile), { recursive: true })
    await writeFile(cacheFile, data)
    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': response.headers.get('content-type') ?? info.contentType,
        'Cache-Control': 'public, max-age=604800'
      }
    })
  } catch {
    return new Response('Tile unavailable', { status: 503 })
  }
}

export function handleTileProtocol(): void {
  protocol.handle('cityprint', async (request) => {
    try {
      const url = new URL(request.url)
      const provider = url.hostname as Provider
      const parts = url.pathname.split('/').filter(Boolean)
      if (parts.length !== 3) return new Response('Invalid tile path', { status: 400 })
      const [z, x, yPart] = parts
      const y = yPart.replace(/\.(png|jpg|jpeg)$/i, '')
      return await loadTile(provider, Number(z), Number(x), Number(y))
    } catch {
      return new Response('Invalid tile request', { status: 400 })
    }
  })
}
