import { DEFAULT_AREA } from '../src/shared/types'
import { configureRuntime } from '../src/main/services/runtime'
import { fetchOsm } from '../src/main/services/overpass'
import { fetchLidarGrid } from '../src/main/services/lidar'
import { areaBounds, expandBounds, ringCentroid, ringBounds } from '../src/renderer/src/model/geo'
import { parseOsm } from '../src/renderer/src/model/parseOsm'
async function main(){
 configureRuntime({cacheDir:'.cityprint-cache'})
 const area={...DEFAULT_AREA,lat:43.6686,lon:-79.404979,widthM:120,depthM:120,shape:'rectangle' as const}
 const bounds=areaBounds(area)
 const [osm,lidar]=await Promise.all([fetchOsm(expandBounds(bounds,40,area.lat)),fetchLidarGrid(bounds)])
 const buildings=parseOsm(osm.elements,area,0.11).buildings
 console.log('lidar', lidar.grid ? {source:lidar.grid.source,cols:lidar.grid.cols,rows:lidar.grid.rows,w:lidar.grid.west,e:lidar.grid.east,s:lidar.grid.south,n:lidar.grid.north} : lidar.error)
 for(const b of buildings){
  const c=ringCentroid(b.rings[0])
  const dist=Math.hypot(c[0],c[1])
  if(dist<25){
   const bb=ringBounds(b.rings[0])
   console.log('\n',b.id,'dist',dist.toFixed(1),'size',(bb.maxX-bb.minX).toFixed(1),(bb.maxY-bb.minY).toFixed(1),'height',b.heightM.toFixed(2),'minH',b.minHeightM.toFixed(2),'kind',b.kind,'roofShape',JSON.stringify(b.roofShape),'roofH',b.roofHeightM,'levels',b.levels,'parent',b.parentId)
   console.log('tags',JSON.stringify(b.tags))
  }
 }
}
main().catch(e=>{console.error(e);process.exit(1)})
