import { DEFAULT_AREA } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { areaBounds, expandBounds } from '../src/renderer/src/model/geo'
import { parseOsm } from '../src/renderer/src/model/parseOsm'
import { ringCentroid, ringBounds } from '../src/renderer/src/model/geo'
async function main(){
 configureRuntime({cacheDir:'.cache-parts'})
 const area={...DEFAULT_AREA,lat:43.6535,lon:-79.3839,widthM:400,depthM:400,shape:'rectangle' as const}
 const osm=await fetchOsm(expandBounds(areaBounds(area),100,area.lat))
 const parsed=parseOsm(osm.elements,area,0.11)
 console.log('total buildings',parsed.buildings.length)
 for(const b of parsed.buildings){
  const name=b.tags.name||''; const c=ringCentroid(b.rings[0]); const bb=ringBounds(b.rings[0]);
  if(name.includes('City Hall')||b.tags['building:part']==='yes'||b.id==='relation/542980'||b.id==='way/198500761'){
   console.log(b.id, name, 'center',c.map(v=>+v.toFixed(1)), 'size',+(bb.maxX-bb.minX).toFixed(1),+(bb.maxY-bb.minY).toFixed(1), 'part',b.tags['building:part'],'height',b.heightM)
  }
 }
}
main().catch(e=>{console.error(e);process.exit(1)})
