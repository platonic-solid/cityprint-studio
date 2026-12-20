import { DEFAULT_AREA, DEFAULT_SETTINGS } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds } from '../src/renderer/src/model/geo'
import { buildRooferRequest } from '../src/renderer/src/model/rooferPoints'
async function call(req:any){const r=await fetch('http://127.0.0.1:8765/reconstruct',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(req)});return r.json() as any}
async function main(){
 configureRuntime({cacheDir:'.cache-roof-area'})
 const area={...DEFAULT_AREA,lat:43.6686,lon:-79.404979,widthM:80,depthM:80,shape:'rectangle' as const}
 const settings={...DEFAULT_SETTINGS,heightSource:'lidar' as const,scaleMmPerM:2,subject:{mode:'area' as const,preset:'house' as const,scope:'lot' as const,marginM:12},buildings:{...DEFAULT_SETTINGS.buildings,roofSource:'roofer' as const}}
 const bounds=areaBounds(area)
 const [osm,lidar]=await Promise.all([fetchOsm(expandBounds(bounds,80,area.lat)),fetchLidarGrid(bounds)])
 if(!lidar.grid) throw new Error('no lidar')
 const input=buildRooferRequest(area,settings,osm.elements,lidar.grid,2); if(!input)throw new Error('null')
 const batch=await call(input.request)
 const targetIds=['way/804678418~0','way/804678424~0','way/804678434~0']
 for(const id of targetIds){
  const fp=input.request.footprints.find(f=>f.id===id)!; const bb=fp.ring
  const xs=bb.map(p=>p[0]), ys=bb.map(p=>p[1]); const minX=Math.min(...xs)-2,maxX=Math.max(...xs)+2,minY=Math.min(...ys)-2,maxY=Math.max(...ys)+2
  const roof=input.request.points.roof.filter(p=>p[0]>=minX&&p[0]<=maxX&&p[1]>=minY&&p[1]<=maxY)
  const ground=input.request.points.ground.filter(p=>p[0]>=minX&&p[0]<=maxX&&p[1]>=minY&&p[1]<=maxY)
  const single=await call({footprints:[fp],points:{roof,ground}})
  const b=batch.buildings?.find((x:any)=>x.id===id); const s=single.buildings?.[0]
  const stat=(x:any)=>x?{tris:x.triangles.length,z:[Math.min(...x.vertices.map((v:any)=>v[2])).toFixed(1),Math.max(...x.vertices.map((v:any)=>v[2])).toFixed(1)],g:x.stats?.ground,p:x.roofPlanes,rmse:x.stats?.rmse}:null
  console.log(id,'batch',stat(b),'single',stat(s),'points',roof.length,ground.length)
 }
}
main().catch(e=>{console.error(e);process.exit(1)})
