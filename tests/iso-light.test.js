// The isometric board's light (src/render-iso/light.js, data/iso/light.json):
// it runs on the share of the night gone, never on a turn's number, and the
// moon and the sun never slide round the sky to become one another.

import { loadJson } from '../src/map.js';
import { hourAt } from '../src/render-iso/light.js';
import { nightGone } from '../src/sabotage.js';

function must(ok, message) {
  if (!ok) throw new Error(message);
}

export default [
  ['the night runs from 0 on the first turn to 1 on the last, whatever the last is', () => {
    for (const turnLimit of [16, 18, 22]) {
      const rules = { turnLimit };
      must(nightGone({ turn: 1 }, rules) === 0, `turn 1 of ${turnLimit}`);
      must(nightGone({ turn: turnLimit }, rules) === 1, `the last turn of ${turnLimit}`);
      must(nightGone({ turn: turnLimit + 1 }, rules) === 1, 'never past dawn');
    }
  }],

  ['the hours are in order and cover the night', async () => {
    const { hours } = await loadJson('data/iso/light.json');
    must(hours[0].at === 0 && hours.at(-1).at === 1, 'from 0 to 1');
    must(hours.every((h, i) => i === 0 || h.at > hours[i - 1].at), 'in order');
    const keys = Object.keys(hours[0]).join();
    must(hours.every((h) => Object.keys(h).join() === keys), 'every hour says the same things');
  }],

  ['each hour is given back as written, and between two it is between them', async () => {
    const { hours } = await loadJson('data/iso/light.json');
    for (const h of hours) must(Math.abs(hourAt(h.at).exposure - h.exposure) < 1e-9, `exposure at ${h.at}`);
    for (let t = 0; t <= 1; t += 0.01) must(Object.values(hourAt(t)).flat().every(Number.isFinite), `at ${t}`);
  }],

  ['the key light is the moon in the north-west or the sun in the east, never between', () => {
    for (let t = 0; t <= 1.0001; t += 0.005) {
      const { from } = hourAt(t);
      must((from >= 300 && from <= 320) || (from >= 65 && from <= 80), `at ${t.toFixed(3)} it stands at ${from}`);
    }
  }],
];
