import { DEFAULT_AREA, DEFAULT_SETTINGS } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds, pointInRing, ringBounds } from '../src/renderer/src/model/geo'
import { parseOsm } from '../src/renderer/src/model/parseOsm'
import { buildRooferRequest } from '../src/renderer/src/model/rooferPoints'
async function main(){
 configureRuntime({cacheDir:'.cache-roof-area'})
 const area={...DEFAULT_AREA,lat:43.6686,lon:-79.404979,widthM:80,depthM:80,shape:'rectangle' as const}
 const settings={...DEFAULT_SETTINGS,heightSource:'lidar' as const,scaleMmPerM:2,subject:{mode:'area' as const,preset:'house' as const,scope:'lot' as const,marginM:12},buildings:{...DEFAULT_SETTINGS.buildings,roofSource:'roofer' as const}}
 const bounds=areaBounds(area)
 const [osm,lidar]=await Promise.all([fetchOsm(expandBounds(bounds,80,area.lat)),fetchLidarGrid(bounds)]); if(!lidar.grid)throw new Error('no')
 const parsed=parseOsm(osm.elements,area,2)
 const input=buildRooferRequest(area,settings,osm.elements,lidar.grid,2)!;
 for(const id of ['way/804678418~0','way/804678424~0','way/804678434~0','way/804678550~0']){
  const fp=input.request.footprints.find(f=>f.id===id)!; const base=id.split('~')[0]
  const b=parsed.buildings.find(x=>x.id===base)!
  const ring=fp.ring.map(p=>[p[0]*2,p[1]*2] as [number,number])
  const bb=ringBounds(ring)
  const roof=input.request.points.roof.filter(p=>{
    const x=p[0]*2,y=p[1]*2
    return x>=bb.minX-0.5&&x<=bb.maxX+0.5&&y>=bb.minY-0.5&&y<=bb.maxY+0.5&&pointInRing([x,y],ring)
  }).map(p=>p[2]).sort((a,b)=>a-b)
  const q=(f:number)=>roof[Math.min(roof.length-1,Math.floor(roof.length*f))]?.toFixed(1)
  console.log(id,'tags',b.tags,'heightM',b.heightM.toFixed(1),'minH',b.minHeightM,'points',roof.length,'h p5/median/p95/max',q(.05),q(.5),q(.95),roof[roof.length-1]?.toFixed(1))
 }
}
main().catch(e=>{console.error(e);process.exit(1)})
