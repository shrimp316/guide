export function normalize(request) {
  const { mode, width = 13, height = 13, settings = {} } = request;
  const n = width * height;
  const seconds = settings.timeLimitSeconds ?? 60;
  if (!['min_area','min_distance'].includes(mode) ||
      ![width,height].every(x => Number.isSafeInteger(x) && x > 0) ||
      !Number.isFinite(seconds) || seconds < 0) throw Error('잘못된 지도 또는 계산 설정입니다.');
  const fixed = {exactMagicVisit:true, allowBidirectional:true, allowMineTraversal:true,
    returnRequired:false, considerTreeRemovalCost:false};
  if (mode === 'min_distance') fixed.allowedExtraDistance = 0;
  for (const [key,value] of Object.entries(fixed))
    if (key in settings && settings[key] !== value) throw Error('지원하지 않는 설정입니다. ' + key);
  const seen = new Set();
  function cells(list, prefix) {
    const ids = new Set();
    return list.map(({x,y,id},i) => {
      id ??= prefix + String(i+1).padStart(2,'0');
      const cell = y * width + x;
      if (![x,y].every(Number.isInteger) || x<0 || y<0 || x>=width || y>=height ||
          seen.has(cell) || ids.has(id) || !['string','number'].includes(typeof id))
        throw Error('좌표 범위, 중복 칸 또는 식별자를 확인하세요.');
      ids.add(id);
      seen.add(cell);
      return {cell,id};
    });
  }
  const mines = cells(request.mines,'M'), circles = cells(request.magicCircles,'C');
  if (!mines.length || !circles.length) throw Error('광산과 마법진이 각각 하나 이상 필요합니다.');
  if (n * 2 ** circles.length > 500000) throw Error('브라우저에서 처리할 수 있는 상태 수를 초과했습니다.');
  const blocked = new Set(cells(request.blocked ?? [],'B').map(t=>t.cell));
  return {mode,width,height,n,seconds,mines,circles,blocked};
}
