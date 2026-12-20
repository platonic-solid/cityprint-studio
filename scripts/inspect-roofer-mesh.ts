import { DEFAULT_AREA, DEFAULT_SETTINGS } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds } from '../src/renderer/src/model/geo'
import { buildRooferRequest } from '../src/renderer/src/model/rooferPoints'
async function main(){
 configureRuntime({cacheDir:'.cache-roof-area'})
 const area={...DEFAULT_AREA,lat:43.6686,lon:-79.404979,widthM:80,depthM:80,shape:'rectangle' as const}
 const settings={...DEFAULT_SETTINGS,heightSource:'lidar' as const,scaleMmPerM:2,subject:{mode:'area' as const,preset:'house' as const,scope:'lot' as const,marginM:12},buildings:{...DEFAULT_SETTINGS.buildings,roofSource:'roofer' as const}}
 const [osm,lidar]=await Promise.all([fetchOsm(expandBounds(areaBounds(area),80,area.lat)),fetchLidarGrid(areaBounds(area))]); if(!lidar.grid)throw new Error('no')
 const input=buildRooferRequest(area,settings,osm.elements,lidar.grid,2)!; const id='way/804678418~0'
 const fp=input.request.footprints.find(f=>f.id===id)!; const xs=fp.ring.map(p=>p[0]),ys=fp.ring.map(p=>p[1]); const minX=Math.min(...xs)-2,maxX=Math.max(...xs)+2,minY=Math.min(...ys)-2,maxY=Math.max(...ys)+2
 const roof=input.request.points.roof.filter(p=>p[0]>=minX&&p[0]<=maxX&&p[1]>=minY&&p[1]<=maxY); const ground=input.request.points.ground.filter(p=>p[0]>=minX&&p[0]<=maxX&&p[1]>=minY&&p[1]<=maxY)
 const r=await fetch('http://127.0.0.1:8765/reconstruct',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({footprints:[fp],points:{roof,ground}})}); const d=await r.json() as any; const b=d.buildings[0]
 console.log('stats',b.stats,'tris',b.triangles.length)
 let maxEdge=0; for(const t of b.triangles){const p=t.map((i:number)=>b.vertices[i]); for(let i=0;i<3;i++){const a=p[i],c=p[(i+1)%3]; maxEdge=Math.max(maxEdge,Math.hypot(a[0]-c[0],a[1]-c[1],a[2]-c[2]))}}
 console.log('maxEdge',maxEdge,'verts',b.vertices.length)
 console.log('zcounts',Object.entries(b.vertices.reduce((a:any,v:any)=>{const k=v[2].toFixed(1);a[k]=(a[k]||0)+1;return a},{})))
}
main().catch(e=>{console.error(e);process.exit(1)})
