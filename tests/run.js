// A tiny in-browser test runner. Each test file exports an array of
// [name, fn] pairs; fn may be async and throws to fail.

import airfieldTests from './airfield.test.js';
import aqueductTests from './aqueduct.test.js';
import assetTests from './assets.test.js';
import boardContractTests from './board-contract.test.js';
import canisterTests from './canisters.test.js';
import claimTests from './claims.test.js';
import combatTests from './combat.test.js';
import cueTests from './cues.test.js';
import difficultyTests from './difficulty.test.js';
import dropTests from './drop.test.js';
import enemyTests from './enemy.test.js';
import gunnersideTests from './gunnerside.test.js';
import helpTests from './help.test.js';
import hintTests from './hints.test.js';
import isoArtTests from './iso-art.test.js';
import isoCameraTests from './iso-camera.test.js';
import isoLandTests from './iso-land.test.js';
import isoLightTests from './iso-light.test.js';
import layoutTests from './layout.test.js';
import lessonTests from './lessons.test.js';
import missionTests from './missions.test.js';
import panelTests from './panels.test.js';
import playtestTests from './playtest.test.js';
import sabotageTests from './sabotage.test.js';
import sightTests from './sight.test.js';
import soundTests from './sound.test.js';
import speechTests from './speech.test.js';
import trackTests from './tracks.test.js';
import trainTests from './train.test.js';
import traitTests from './traits.test.js';

const suites = [['traits', traitTests], ['enemies', enemyTests], ['combat', combatTests], ['sabotage', sabotageTests], ['drop', dropTests], ['speech', speechTests], ['hints', hintTests], ['difficulty', difficultyTests], ['missions', missionTests], ['airfield', airfieldTests], ['train', trainTests], ['canisters', canisterTests], ['aqueduct', aqueductTests], ['sight', sightTests], ['cues', cueTests], ['lessons', lessonTests], ['help', helpTests], ['layout', layoutTests], ['playtest', playtestTests], ['tracks', trackTests], ['gunnerside', gunnersideTests], ['panels', panelTests], ['sound', soundTests], ['assets', assetTests], ['claims', claimTests], ['iso art', isoArtTests], ['iso camera', isoCameraTests], ['iso land', isoLandTests], ['iso light', isoLightTests], ['board contract', boardContractTests]];

const list = document.getElementById('results');
const summary = document.getElementById('summary');
let passed = 0;
let failed = 0;

for (const [suite, tests] of suites) {
  for (const [name, fn] of tests) {
    const item = document.createElement('li');
    try {
      await fn();
      passed++;
      item.className = 'pass';
      item.textContent = `PASS  ${suite} › ${name}`;
    } catch (error) {
      failed++;
      item.className = 'fail';
      item.textContent = `FAIL  ${suite} › ${name}\n      ${error.message}`;
      console.error(error);
    }
    list.appendChild(item);
  }
}

summary.className = failed ? 'fail' : 'pass';
summary.textContent = `${passed} passed, ${failed} failed`;
