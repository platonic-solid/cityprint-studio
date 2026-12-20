import { MeshBuilder, addExtrudedRings, addPitchedRoof } from '../src/renderer/src/model/mesh'
import type { Pt } from '../src/renderer/src/model/geo'

const mesh = new MeshBuilder()
const ring: Pt[] = [[-5,-3],[5,-3],[5,3],[-5,3]]
addExtrudedRings(mesh, [ring], () => 10, () => 0, { topCap: false })
addPitchedRoof(mesh, ring, 10, 1)
const p = mesh.finish()
const m = new Map<string, number>()
for (let t = 0; t < p.length/9; t++) {
  const vs=[] as number[][]
  for(let k=0;k<3;k++){const i=t*9+k*3;vs.push([p[i],p[i+1],p[i+2]])}
  for(let e=0;e<3;e++){const a=vs[e].map(n=>n.toFixed(3)).join(',');const b=vs[(e+1)%3].map(n=>n.toFixed(3)).join(',');const key=a<b?a+'|'+b:b+'|'+a;m.set(key,(m.get(key)||0)+1)}
}
const open=[...m].filter(([,c])=>c===1)
console.log('tris', p.length/9, 'open', open.length)
console.log(open)
console.log('edges', [...m].filter(([,c])=>c>2).length)
