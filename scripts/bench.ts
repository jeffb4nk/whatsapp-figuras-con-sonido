/** Mide el tiempo de cada etapa de la conversión: `npm run bench -- video.mp4 [--entero]` */
import { readFile } from 'node:fs/promises';
import { createAnimatedSticker } from '../src/convert.js';

const file = process.argv.slice(2).find(a => !a.startsWith('--'));
if (!file) { console.error('Uso: npm run bench -- video.mp4 [--entero]'); process.exit(1); }
const input = await readFile(file);
for (let round = 1; round <= 2; round++) {
  const steps: string[] = [];
  const t0 = performance.now();
  const result = await createAnimatedSticker(input, {
    withAudio: true, fit: process.argv.includes('--inteiro') || process.argv.includes('--entero') ? 'inteiro' : 'cortar',
    onStep: (step, ms) => steps.push(`${step} ${ms.toFixed(0)} ms`),
  });
  console.log(`ronda ${round}: ${(performance.now() - t0).toFixed(0)} ms en total — figura ${(result.sticker.length / 1024).toFixed(0)} KB, ` +
    `audio ${result.audio ? `${(result.audio.length / 1024).toFixed(0)} KB${result.audioSilent ? ' (silencioso)' : ''}` : 'ninguno'}`);
  console.log(`  ${steps.join(' | ')}`);
}
