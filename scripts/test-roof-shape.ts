import { MeshBuilder, addPyramidRoof, addRidgedRoof, addRoofBottom, addShedRoofSolid, roofRidgeHalf } from '../src/renderer/src/model/mesh'
function edges(mesh: MeshBuilder) {
  const p = mesh.positions
  const map = new Map<string, number>()
  for (let t = 0; t < p.length / 9; t++) {
    const vs = [0,1,2].map(k => [p[t*9+k*3],p[t*9+k*3+1],p[t*9+k*3+2]].map(n=>n.toFixed(4)).join(','))
    for (let e=0;e<3;e++) {
      const a=vs[e], b=vs[(e+1)%3]
      if (a===b) continue
      const k=a<b?a+'|'+b:b+'|'+a
      map.set(k,(map.get(k)??0)+1)
    }
  }
  let boundary=0; for(const c of map.values()) if(c===1) boundary++
  return {tris:p.length/9,boundary}
}
const rect = [[0,0],[10,0],[10,6],[0,6]] as any
for (const style of ['pyramid','gable','hip','shed']) {
  const mesh=new MeshBuilder(1e6)
  if(style==='pyramid') addPyramidRoof(mesh,rect,0,3)
  if(style==='gable') addRidgedRoof(mesh,rect,0,3,roofRidgeHalf(rect,true))
  if(style==='hip') addRidgedRoof(mesh,rect,0,3,roofRidgeHalf(rect,false))
  if(style==='shed') addShedRoofSolid(mesh,rect,0,3,[0,1])
  if(style!=='shed') addRoofBottom(mesh,rect,0)
  console.log(style,edges(mesh))
}
