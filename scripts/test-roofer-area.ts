import { DEFAULT_AREA, DEFAULT_SETTINGS } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds, ringBounds } from '../src/renderer/src/model/geo'
import { buildRooferRequest } from '../src/renderer/src/model/rooferPoints'
async function main(){
 configureRuntime({cacheDir:'.cache-roof-area'})
 const area={...DEFAULT_AREA,lat:43.6686,lon:-79.404979,widthM:80,depthM:80,shape:'rectangle' as const}
 const settings={...DEFAULT_SETTINGS,heightSource:'lidar' as const,scaleMmPerM:2,subject:{mode:'area' as const,preset:'house' as const,scope:'lot' as const,marginM:12},buildings:{...DEFAULT_SETTINGS.buildings,roofSource:'roofer' as const}}
 const bounds=areaBounds(area)
 const [osm,lidar]=await Promise.all([fetchOsm(expandBounds(bounds,80,area.lat)),fetchLidarGrid(bounds)])
 if(!lidar.grid) throw new Error('no lidar')
 const input=buildRooferRequest(area,settings,osm.elements,lidar.grid,2)
 if(!input){console.log('null input');return}
 console.log('request',{buildings:input.buildings,roof:input.roofPoints,ground:input.groundPoints,footprints:input.request.footprints.length})
 const res=await fetch('http://127.0.0.1:8765/reconstruct',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...input.request,lod:'13'})})
 const data=await res.json() as any; require('node:fs').writeFileSync('/tmp/roofer-area-final.json', JSON.stringify(data))
 console.log('response',{ok:data.ok,count:data.buildingCount,planes:data.roofPlanes,error:data.error})
 for(const b of (data.buildings??[])){
  const fp=input.request.footprints.find((f:any)=>f.id===b.id)?.ring as any
  const fb=fp?ringBounds(fp.map((p:any)=>[p[0]*2,p[1]*2])):null
  const xs=b.vertices.map((v:any)=>v[0]*2),ys=b.vertices.map((v:any)=>v[1]*2),zs=b.vertices.map((v:any)=>v[2])
  console.log(b.id,'fp',fp?[(fb.maxX-fb.minX).toFixed(1),(fb.maxY-fb.minY).toFixed(1)]:null,'mesh',[(Math.max(...xs)-Math.min(...xs)).toFixed(1),(Math.max(...ys)-Math.min(...ys)).toFixed(1)],'z',[Math.min(...zs).toFixed(1),Math.max(...zs).toFixed(1)],'g',b.stats?.ground,'tri',b.triangles.length)
 }
}
main().catch(e=>{console.error(e);process.exit(1)})
