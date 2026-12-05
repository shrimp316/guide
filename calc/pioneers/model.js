import { Master } from '../new-world/engine/master.js';
import { BigNumber } from '../new-world/engine/bignum.js';
import { ensurePioneers, layoutSeed } from '../new-world/engine/pioneers_map.js';

export const seasonId = e => `${e.eventKey}:${e.Number}`;
export function eventStatus(event, now = Date.now()) {
  return now < Date.parse(event.startAt) ? '예정' : now <= Date.parse(event.endAt) ? '진행 중' : '종료';
}
export function currentSeason(events, now = Date.now()) {
  return events.filter(e => eventStatus(e, now) === '진행 중').sort((a,b) => Date.parse(b.startAt)-Date.parse(a.startAt))[0]
    || events.filter(e => eventStatus(e, now) === '예정').sort((a,b) => Date.parse(a.startAt)-Date.parse(b.startAt))[0]
    || [...events].sort((a,b) => Date.parse(b.startAt)-Date.parse(a.startAt))[0];
}
export function seasonAvailability(events, now = Date.now()) {
  if (events.some(e => eventStatus(e, now) === '진행 중')) return 'active';
  return events.some(e => eventStatus(e, now) === '예정') ? 'upcoming' : 'waiting';
}
export function generateMaps(data, event) {
  const master = new Master(data), start = Date.parse(event.startAt), end = Date.parse(event.endAt);
  if (!Number.isInteger(event.Seed) || event.Seed < -0x80000000 || event.Seed > 0xffffffff || !Number.isInteger(event.Number) || event.Number < 1 || !(end > start)) throw new Error('Invalid event');
  return [0,1,2].map(difficulty => {
    const g = { m: master, GameMode: 10, Pioneers: null, PioneersIngots: BigNumber.ZERO, PioneersManaStone: BigNumber.ZERO };
    if (ensurePioneers(g, event.Number, event.Seed, difficulty, start, end, start) !== 0) throw new Error('Map generation failed');
    return { event, Difficulty: difficulty, LayoutSeed: layoutSeed(event.Seed,event.Number,difficulty), Size: g.Pioneers.Size, StartCell: g.Pioneers.StartCell,
      Tiles: g.Pioneers.Tiles.map(({ Cell,X,Y,Terrain,OreId,ForestType,Revealed }) => ({ Cell,X,Y,Terrain,OreId,ForestType,Revealed })) };
  });
}
