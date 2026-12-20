import { writeFileSync } from 'node:fs'
import { DEFAULT_AREA, DEFAULT_SETTINGS } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds } from '../src/renderer/src/model/geo'
import { buildRooferRequest } from '../src/renderer/src/model/rooferPoints'
async function main(){
const area={...DEFAULT_AREA,lat:43.6686,lon:-79.404979,widthM:80,depthM:80,shape:'rectangle' as const}
const settings={...DEFAULT_SETTINGS,heightSource:'lidar' as const,scaleMmPerM:2,subject:{mode:'area' as const,preset:'house' as const,scope:'lot' as const,marginM:12},buildings:{...DEFAULT_SETTINGS.buildings,roofSource:'roofer' as const}}
configureRuntime({cacheDir:'.cache-roof-area'})
const [osm,lidar]=await Promise.all([fetchOsm(expandBounds(areaBounds(area),80,area.lat)),fetchLidarGrid(areaBounds(area))]); if(!lidar.grid)throw new Error('no')
const input=buildRooferRequest(area,settings,osm.elements,lidar.grid,2)!; const id='way/804678418~0'; const fp=input.request.footprints.find(f=>f.id===id)!
const xs=fp.ring.map(p=>p[0]),ys=fp.ring.map(p=>p[1]); const minX=Math.min(...xs)-2,maxX=Math.max(...xs)+2,minY=Math.min(...ys)-2,maxY=Math.max(...ys)+2
const roof=input.request.points.roof.filter(p=>p[0]>=minX&&p[0]<=maxX&&p[1]>=minY&&p[1]<=maxY); const ground=input.request.points.ground.filter(p=>p[0]>=minX&&p[0]<=maxX&&p[1]>=minY&&p[1]<=maxY)
writeFileSync('/tmp/single-req.json',JSON.stringify({footprints:[fp],points:{roof,ground}})); console.log('written',roof.length,ground.length)
}
main().catch((e)=>{console.error(e);process.exit(1)})
