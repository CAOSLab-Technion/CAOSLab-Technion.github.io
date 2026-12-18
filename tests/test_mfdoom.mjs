// Checks of the data-driven control figure (static/js/visuals/mfdoom.js): DeePC with and without the MFDOOM
// correction on the DC-motor example of Barak & Grussler (IFAC WC 2026). Run: node tests/test_mfdoom.mjs [dump.json]
import { writeFileSync } from 'node:fs';
import { run, offlineData, reference, disturbance, sensorNoise, PLANT, TUNING, STEPS } from '../static/js/visuals/mfdoom.js';

let fails = 0;
const check = (ok, msg) => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
const maxAbs = (v, from = 0, to = v.length) => { let m = 0; for (let k = from; k < to; k++) m = Math.max(m, Math.abs(v[k])); return m; };
const f4 = (x) => x.toFixed(4);

check(Math.abs(PLANT.c * PLANT.b - 4.590726) < 1e-6, `plant gain c b = ${(PLANT.c * PLANT.b).toFixed(6)}, so G(z) = 4.59/(z - 0.0106)`);
check(Math.abs(Math.atan2(0.309016, 0.951056) * 180 / Math.PI - 18) < 1e-4, 'A_d of the paper is the rotation by 18 degrees per step: period 20 steps = 1 s');
const T0 = performance.now();
const dump = {};
for (const name of ['switch', 'steady']) {
  for (const noisy of [false, true]) {
    const t0 = performance.now();
    const res = run(name, noisy);
    const ms = performance.now() - t0;
    const tag = `${name}${noisy ? ', noise' : ''}`;
    const s = res.mfdoom.start;
    console.log(`     ${tag}: RMS error while disturbed: DeePC ${f4(res.rmsOn.deepc)}, MFDOOM ${f4(res.rmsOn.mfdoom)} (ratio ${f4(res.rmsOn.mfdoom / res.rmsOn.deepc)}); overall ${f4(res.rmsAll.deepc)} / ${f4(res.rmsAll.mfdoom)}; MFDOOM corrects from step ${s} (${(s * PLANT.ts).toFixed(2)} s); ${ms.toFixed(0)} ms`);
    let same = 0; for (let k = 0; k < s; k++) same = Math.max(same, Math.abs(res.deepc.y[k] - res.mfdoom.y[k]));
    check(s > 0 && same === 0, `${tag}: identical runs until MFDOOM corrects (largest difference ${same})`);
    check(res.rmsOn.mfdoom < 0.4 * res.rmsOn.deepc, `${tag}: MFDOOM reduces the RMS error while the disturbance acts by more than 60 %`);
    if (!noisy) {
      const first = Math.round(SCEN(name)[0][1] / PLANT.ts);              // end of the first window or the frequency switch
      check(maxAbs(res.eM, s + 20, first) < 0.01, `${tag}: from 1 s after its start until ${(first * PLANT.ts).toFixed(0)} s, MFDOOM's error stays below 0.01 rad/s (largest ${maxAbs(res.eM, s + 20, first).toExponential(2)})`);
      check(maxAbs(res.eD, s + 20, first) > 0.6, `${tag}: DeePC alone keeps an error above 0.6 rad/s in that time (largest ${f4(maxAbs(res.eD, s + 20, first))})`);
    }
    dump[`${name}/${noisy}`] = { y_deepc: Array.from(res.deepc.y), y_mfdoom: Array.from(res.mfdoom.y), gamma: Array.from(res.mfdoom.gamma),
      start: s, rmsOn: res.rmsOn, rmsAll: res.rmsAll, v: Array.from(res.v), on: Array.from(res.on) };
  }
}
function SCEN(name) { return name === 'switch' ? [[5, 18]] : [[5, 31]]; }
console.log(`     all four runs in ${(performance.now() - T0).toFixed(0)} ms`);
if (process.argv[2]) {
  const d = offlineData();
  writeFileSync(process.argv[2], JSON.stringify({ u_data: Array.from(d.u), y_data: Array.from(d.y), r: Array.from(reference()), noise: Array.from(sensorNoise()), tuning: TUNING, runs: dump }));
  console.log(`     wrote ${process.argv[2]}`);
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
