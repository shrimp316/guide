import { normalize } from './types.js';
import { buildGraph } from './graphBuilder.js';
import { warmStart } from './incumbent.js';
import { measure } from './resultMetrics.js';
import { validateResult } from './routeValidator.js';
import { solveMilp } from './solver.js';

export async function optimize(request, notify=()=>{}) {
  const start=Date.now(), mode=request?.mode;
  const empty=(status,message)=>({mode,status,message,verified:false,
    solver:{elapsedMs:Date.now()-start,stage:'graph',secondaryOptimal:false,objective:null,mipGap:null,bestBound:null}});
  try {
    const m=normalize(request), deadline=start+m.seconds*1000;
    if (!m.seconds) return empty('timeout','계산 시간이 만료됐습니다.');
    const graph=buildGraph(m);
    const minima=graph.sources.map(s=>graph.D[s]);
    if (minima.includes(-1)) return empty('infeasible','모든 마법진을 한 번씩 방문할 수 없는 광산이 있습니다.');
    function finish({paths,status,solver,primaryArea}) {
      const result={mode,status,primaryArea,...measure(m,paths,minima),solver:{...solver,elapsedMs:Date.now()-start}};
      validateResult(request,result);
      result.verified=true;
      return result;
    }
    graph.incumbent=warmStart(graph,mode,Math.min(deadline,start+300));
    const initial=finish({paths:graph.incumbent,status:'feasible',solver:{
      stage:'initial',secondaryOptimal:false,objective:new Set(graph.incumbent.flat()).size,bestBound:null,mipGap:null}});
    notify({type:'incumbent',result:initial});
    const solved=await solveMilp(graph,mode,deadline,(stage,first)=>{
      // Preserve the proven area solution if the worker reaches its hard
      // deadline while HiGHS is reducing the secondary distance objective.
      if (first) notify({type:'incumbent',result:finish({...first,status:'feasible'})});
      notify({type:'progress',message:stage==='area'?'전체 점유 칸 수 최적화 중':'최소 면적에서 총 이동 거리 최적화 중'});
    });
    if (!solved.paths) throw Error('유효한 초기 경로와 솔버 결과가 일치하지 않습니다.');
    return finish(solved);
  } catch (error) {
    return empty('error',error.message);
  }
}
