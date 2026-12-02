import { buildGrowthTracks } from './growth-upgrades.js';
import { buildAdditionalTracks } from './additional-upgrades.js';
import { buildDirectTracks } from './direct-upgrades.js';
import { buildArchiveTracks } from './archive-upgrades.js';
import { buildTrainingTracks } from './training-upgrades.js';

export function buildGrowthCatalog(snapshot, sources, objective = 'power') {
  const archive = buildArchiveTracks(snapshot,sources.archive,objective);
  const books = buildAdditionalTracks(snapshot,sources.additional,objective,{
    codexTrack:archive.tracks.find(track=>track.id==='archive:codex'),
    directData:sources.direct,
  });
  const sections = [
    {name:'신수 각성·폭주',...buildGrowthTracks(snapshot,sources.upgrades,objective)},
    {name:'금서·선행 서재',...books},
    {name:'우주 연구소',...buildDirectTracks(snapshot,sources.direct,objective)},
    {name:'금서 코덱스',...archive},
    {name:'명상·진리의 길·스캐너',...buildTrainingTracks(snapshot,sources.training,objective)},
  ];
  return {
    tracks:sections.flatMap(row=>row.tracks || []),
    opportunities:sections.flatMap(row=>row.opportunities || []),
    excluded:sections.flatMap(row=>row.excluded || []),
    blockedTargets:sections.flatMap(row=>row.blockedTargets || []),
    assumptions:sections.flatMap(row=>row.assumptions || []),
    coverage:sections.map(row=>row.coverage).filter(Boolean).join(' / '),
    scope:sections.map(row=>({name:row.name,coverage:row.coverage})),
  };
}
