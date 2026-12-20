import { DEFAULT_AREA } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds, makeFrame, pointInRing, projectLonLat, ringBounds, ringCentroid, unprojectPt } from '../src/renderer/src/model/geo'
import { parseOsm } from '../src/renderer/src/model/parseOsm'
import type { LidarGrid } from '../src/shared/types'
function sample(grid: LidarGrid, lon:number, lat:number){ if(lon<grid.west||lon>grid.east||lat<grid.south||lat>grid.north)return null; const fx=((lon-grid.west)/(grid.east-grid.west))*(grid.cols-1); const fy=((lat-grid.south)/(grid.north-grid.south))*(grid.rows-1); const x0=Math.max(0,Math.min(grid.cols-1,Math.floor(fx))),y0=Math.max(0,Math.min(grid.rows-1,Math.floor(fy))),x1=Math.min(grid.cols-1,x0+1),y1=Math.min(grid.rows-1,y0+1),tx=fx-x0,ty=fy-y0; const a=(i:number,j:number)=>grid.dsm[j*grid.cols+i], b=(i:number,j:number)=>grid.dtm[j*grid.cols+i]; const dsm=(a(x0,y0)*(1-tx)+a(x1,y0)*tx)*(1-ty)+(a(x0,y1)*(1-tx)+a(x1,y1)*tx)*ty; const dtm=(b(x0,y0)*(1-tx)+b(x1,y0)*tx)*(1-ty)+(b(x0,y1)*(1-tx)+b(x1,y1)*tx)*ty; return {dsm,dtm}; }
async function main(){
 configureRuntime({cacheDir:'.cityprint-cache'})
 const area={...DEFAULT_AREA,lat:43.6686,lon:-79.404979,widthM:80,depthM:80,shape:'rectangle' as const}; const bounds=areaBounds(area)
 const [osm,lidar]=await Promise.all([fetchOsm(expandBounds(bounds,40,area.lat)),fetchLidarGrid(bounds)]); if(!lidar.grid)throw new Error('no grid')
 const frame=makeFrame(area.lat,area.lon); const buildings=parseOsm(osm.elements,area,2).buildings
 let focus=null as any, d=Infinity
 for(const b of buildings){ const c=ringCentroid(b.rings[0]); const dd=Math.hypot(c[0],c[1]); if(dd<d){d=dd;focus=b} }
 console.log('focus',focus.id,focus.tags,'height',focus.heightM,'dist',d.toFixed(2))
 const outer=focus.rings[0], bb=ringBounds(outer); const vals:number[]=[]
 for(let i=1;i<=7;i++)for(let j=1;j<=7;j++){ const px=bb.minX+((bb.maxX-bb.minX)*i)/8, py=bb.minY+((bb.maxY-bb.minY)*j)/8; if(!pointInRing([px,py],outer))continue; const ll=unprojectPt([px/2,py/2],frame); const s=sample(lidar.grid!,ll.lon,ll.lat); if(s) vals.push(s.dsm-s.dtm) }
 vals.sort((a,b)=>a-b); console.log('samples',vals.length,'min',vals[0]?.toFixed(2),'p20',vals[Math.floor(vals.length*.2)]?.toFixed(2),'median',vals[Math.floor(vals.length*.5)]?.toFixed(2),'p90',vals[Math.floor(vals.length*.9)]?.toFixed(2),'max',vals.at(-1)?.toFixed(2))
}
main().catch(e=>{console.error(e);process.exit(1)})
