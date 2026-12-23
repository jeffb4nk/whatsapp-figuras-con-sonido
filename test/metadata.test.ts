import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnimatedSticker, createStaticSticker } from '../src/convert.js';
import { inspectWebp, readStickerMetadata } from '../src/webp.js';
import { syntheticImage, syntheticVideo } from './helpers.js';

const META = { packName: 'Creada por Dexter', publisher: '' };

function checkMetadata(webp: Buffer) {
  const vp8x = webp.indexOf('VP8X', 12, 'ascii');
  assert.equal(vp8x, 12, 'VP8X debe ser el primer bloque');
  assert.ok(webp[20]! & 0x08, 'flag EXIF activada en el VP8X');
  const info = inspectWebp(webp); // RIFF y bloques consistentes
  assert.equal(info.width, 512);
  assert.equal(info.height, 512);
  const meta = readStickerMetadata(webp);
  assert.equal(meta?.['sticker-pack-name'], 'Creada por Dexter');
  assert.equal(meta?.['sticker-pack-publisher'], '');
  assert.equal(typeof meta?.['sticker-pack-id'], 'string');
}

test('la figura animada lleva el nombre del paquete en el EXIF', async () => {
  const result = await createAnimatedSticker(await syntheticVideo(2, false), { meta: META });
  checkMetadata(result.sticker);
  assert.equal(inspectWebp(result.sticker).animated, true);
});

test('la figura estática lleva el nombre del paquete en el EXIF', async () => {
  const result = await createStaticSticker(await syntheticImage(), 'cortar', META);
  checkMetadata(result.sticker);
});

test('sin metadatos el archivo no agrega EXIF', async () => {
  const result = await createStaticSticker(await syntheticImage());
  assert.equal(readStickerMetadata(result.sticker), undefined);
});
