// Preuves m3 (clamp workH=80 sur panoramas 360° larges) et m6 (formatRaHms 60s).
// Exécution depuis la racine du dépôt :
//   node docs/audits/2026-12-19-preuves/05_frontend_panorama_and_format.mjs

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { transformSync } = await import(
  pathToFileURL(path.resolve('frontend/node_modules/esbuild/lib/main.js')).href
);

async function loadTs(relPath) {
  const src = fs.readFileSync(path.resolve(relPath), 'utf8');
  const { code } = transformSync(src, { loader: 'ts', format: 'esm' });
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}

const pano = await loadTs('frontend/src/utils/panoramaHorizon.ts');
const fmt = await loadTs('frontend/src/utils/format.ts');

console.log('=== m3 : PanoramaHorizonModal clamp workH >= 80 ===');
for (const [label, sw, sh] of [
  ['Panorama 360° standard (8000x1600, ratio 5:1)', 8000, 1600],
  ['Panorama smartphone large (12000x1000, ratio 12:1)', 12000, 1000],
  ['Panorama smartphone ultra-large (15000x1000, ratio 15:1)', 15000, 1000],
]) {
  const workW = Math.min(720, Math.max(180, sw));
  const workH = Math.max(80, Math.min(540, Math.round((workW * sh) / sw)));
  const trueFocalFrac = pano.cylinderFocalFracFor360(sw, sh);
  const modalFocalFrac = pano.cylinderFocalFracFor360(workW, workH);
  const altTrue = pano.yFracToAltitudeDeg(0.15, {
    horizonYFrac: 0.5,
    verticalFovDeg: 60,
    cylinderFocalFrac: trueFocalFrac,
  });
  const altModal = pano.yFracToAltitudeDeg(0.15, {
    horizonYFrac: 0.5,
    verticalFovDeg: 60,
    cylinderFocalFrac: modalFocalFrac,
  });
  console.log(
    `  ${label}:\n` +
    `    workW=${workW}, workH=${workH} (non clampé=${Math.round((workW * sh) / sw)}) | ` +
    `focalFrac réel=${trueFocalFrac.toFixed(3)} vs modal=${modalFocalFrac.toFixed(3)} | ` +
    `alt(Δy=0.35) réelle=${altTrue.toFixed(2)}° vs calculée=${altModal.toFixed(2)}° ` +
    `(erreur=${(altModal - altTrue) >= 0 ? '+' : ''}${(altModal - altTrue).toFixed(2)}°)`
  );
}

console.log('\n=== m6 (TypeScript) : arrondi 60s dans formatRaHms ===');
for (const ra of [14.9999, 359.9999, 83.9999]) {
  console.log(`  formatRaHms(${ra}) = "${fmt.formatRaHms(ra)}"`);
}
