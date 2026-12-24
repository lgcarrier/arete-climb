// First Light. Station s follows the ridge in metres; lat is measured from
// the centre of the boot trench. The mesh and the simulation use these weights.
import { smooth } from './noise.js';

export const START = 40, SPLIT = 70, FINISH = 100;
export const ICE = { start: 63, end: 67 };
export const FORKS = [
  { start: 48, end: 59, shelter: 1, warning: 52, strength: 1.45 },
  { start: 82, end: 95, shelter: -1, warning: 85, strength: 1.65 },
];

function patch(s, start, end) {
  return smooth(start - 0.7, start + 0.6, s) * smooth(end + 0.7, end - 0.6, s);
}

export function terrainAt(s, lat) {
  const edge = 0.046 * Math.sin(s * 3.3) + 0.022 * Math.sin(s * 7.2);
  const bank = smooth(0.25, 0.47, Math.abs(lat) + edge);
  const first = patch(s, FORKS[0].start, FORKS[0].end);
  const last = patch(s, FORKS[1].start, FORKS[1].end);
  const crossing = patch(s + 0.58 * lat, ICE.start, ICE.end);
  const safe = smooth(0.12, 0.34, -lat + edge);
  const ice = Math.max(last * (1 - safe), crossing) * smooth(1.05, 0.69, Math.abs(lat) + edge);
  const powder = (1 - ice) * Math.max(bank, first * smooth(0.08, 0.32, lat + edge), last * safe);
  return { ice, powder, packed: 1 - ice - powder };
}
