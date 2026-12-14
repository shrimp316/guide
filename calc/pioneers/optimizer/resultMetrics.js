export function measure(model,paths,minima) {
  const {width,mines,circles} = model;
  const magic = new Map(circles.map(t=>[t.cell,t.id]));
  const point = v=>({x:v%width,y:Math.floor(v/width)});
  const occupied = new Set(), links = new Map();
  let totalDistance=0;
  const mineRoutes = paths.map((path,i)=>{
    const distance = path.length-1;
    totalDistance += distance;
    for (let j=0;j<path.length;j++) {
      const v=path[j];
      occupied.add(v);
      if (j) {
        const a=Math.min(v,path[j-1]), b=Math.max(v,path[j-1]);
        links.set(a+','+b,[point(a),point(b)]);
      }
    }
    return {mineId:mines[i].id,distance,minimumDistance:minima[i],extraDistance:distance-minima[i],
      magicVisitOrder:path.filter(v=>magic.has(v)).map(v=>magic.get(v)),path:path.map(point)};
  });
  const minimumPossibleDistance = minima.reduce((a,b)=>a+b,0);
  return {occupiedTileCount:occupied.size,roadTileCount:occupied.size-mines.length-circles.length,
    physicalEdgeCount:links.size,totalDistance,minimumPossibleDistance,distanceOverhead:totalDistance-minimumPossibleDistance,
    occupiedTiles:[...occupied].map(point),edges:[...links.values()],mineRoutes};
}
