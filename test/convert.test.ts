import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createAnimatedSticker, createStaticSticker, MAX_ANIMATED_BYTES, MAX_STATIC_BYTES } from '../src/convert.js';
import { ConversionError, probe, runFull, withTempDir } from '../src/ffmpeg.js';
import { syntheticImage, syntheticVideo } from './helpers.js';

test('video con audio se convierte en WebP animado 512×512 dentro del límite', async () => {
  const result = await createAnimatedSticker(await syntheticVideo(3));
  assert.equal(result.animated, true);
  assert.equal(result.hasAudio, true);
  assert.equal(result.trimmed, false);
  assert.ok(result.sticker.length <= MAX_ANIMATED_BYTES);
  assert.ok(Math.abs(result.durationMs - 3000) < 200, `duración ${result.durationMs}`);
});

/** Rectángulo y presencia de alfa del primer cuadro (ANMF) de un WebP animado. */
function firstFrame(webp: Buffer) {
  let offset = 12;
  while (offset < webp.length) {
    const type = webp.toString('ascii', offset, offset + 4), size = webp.readUInt32LE(offset + 4), body = offset + 8;
    if (type === 'ANMF') return {
      x: webp.readUIntLE(body, 3) * 2, y: webp.readUIntLE(body + 3, 3) * 2,
      w: webp.readUIntLE(body + 6, 3) + 1, h: webp.readUIntLE(body + 9, 3) + 1,
      alpha: webp.subarray(body + 16, body + size).includes(Buffer.from('ALPH')),
    };
    offset = body + size + (size % 2);
  }
  throw new Error('sin cuadros');
}

test('video vertical: "cortar" llena todo el cuadrado, opaco, sin bordes', async () => {
  const result = await createAnimatedSticker(await syntheticVideo(2, false, 180, 320));
  assert.deepEqual(firstFrame(result.sticker), { x: 0, y: 0, w: 512, h: 512, alpha: false });
});

test('video vertical: modo entero deja los lados fuera del primer cuadro (transparentes)', async () => {
  const result = await createAnimatedSticker(await syntheticVideo(2, false, 180, 320), { fit: 'inteiro' });
  const frame = firstFrame(result.sticker);
  assert.ok(frame.alpha || frame.w < 512, `quadro ${JSON.stringify(frame)}`);
  assert.ok(frame.h === 512);
});

test('el video largo se corta en 10 s', async () => {
  const result = await createAnimatedSticker(await syntheticVideo(13, false, 160));
  assert.equal(result.trimmed, true);
  assert.equal(result.hasAudio, false);
  assert.ok(result.durationMs <= 10_050 && result.durationMs > 9_500, `duración ${result.durationMs}`);
});

test('con withAudio, el audio sale junto: Ogg/Opus mono con la duración de la figura', async () => {
  const result = await createAnimatedSticker(await syntheticVideo(4), { withAudio: true });
  assert.ok(result.audio, String(result.audioError));
  assert.equal(result.audioSilent, false);
  assert.equal(result.audio.toString('ascii', 0, 4), 'OggS');
  await withTempDir(async dir => {
    const path = join(dir, 'a.ogg');
    await writeFile(path, result.audio!);
    const out = JSON.parse((await runFull('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,channels:format=duration', '-of', 'json', path])).stdout);
    assert.equal(out.streams[0].codec_name, 'opus');
    assert.equal(out.streams[0].channels, 1);
    assert.ok(Math.abs(Number(out.format.duration) * 1000 - result.durationMs) < 150);
  });
});

test('sin withAudio no extrae audio; video sin pista de audio se avisa', async () => {
  const plain = await createAnimatedSticker(await syntheticVideo(2));
  assert.equal(plain.hasAudio, true);
  assert.equal(plain.audio, undefined);
  const mute = await createAnimatedSticker(await syntheticVideo(2, false), { withAudio: true });
  assert.equal(mute.hasAudio, false);
  assert.equal(mute.audio, undefined);
});

test('pista de audio en silencio se marca como silenciosa', async () => {
  const result = await createAnimatedSticker(await syntheticVideo(2, 'silencio'), { withAudio: true });
  assert.equal(result.hasAudio, true);
  assert.equal(result.audioSilent, true);
});

test('video pesado (más largo que 3 s, mucho movimiento) cabe en 500 KB y usa la estimación', async () => {
  const steps: string[] = [];
  const video = await withTempDir(async dir => {
    const out = join(dir, 'pesado.mp4');
    const { ffmpeg } = await import('../src/ffmpeg.js');
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=6,noise=alls=30:allf=t+u',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '4M', '-pix_fmt', 'yuv420p', out]);
    const { readFile } = await import('node:fs/promises');
    return readFile(out);
  });
  const result = await createAnimatedSticker(video, { onStep: step => steps.push(step) });
  assert.ok(result.sticker.length <= MAX_ANIMATED_BYTES);
  assert.ok(steps.includes('estimar'), steps.join(','));
  assert.equal(steps.filter(s => s.startsWith('codificar')).length >= 1, true);
});

test('archivo que no es video da un error amigable', async () => {
  await assert.rejects(createAnimatedSticker(Buffer.from('esto no es un video'.repeat(50))), ConversionError);
  await assert.rejects(createAnimatedSticker(Buffer.alloc(0)), /vacío/);
});

test('foto se convierte en figura estática 512×512 hasta 100 KB', async () => {
  const result = await createStaticSticker(await syntheticImage());
  assert.equal(result.animated, false);
  assert.ok(result.sticker.length <= MAX_STATIC_BYTES);
  await withTempDir(async dir => {
    const path = join(dir, 's.webp');
    await writeFile(path, result.sticker);
    const info = await probe(path);
    assert.equal(info.width, 512);
    assert.equal(info.height, 512);
  });
});

test('fragmento: empieza en el punto pedido y respeta la duración', async () => {
  // 20 s de video; tono de 440 Hz solo en los primeros 10 s, silencio después.
  const video = await withTempDir(async dir => {
    const out = join(dir, 'tom-depois-silencio.mp4');
    const { ffmpeg } = await import('../src/ffmpeg.js');
    await ffmpeg(['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=12:duration=20',
      '-f', 'lavfi', '-i', "aevalsrc='if(lt(t,10),sin(2*PI*440*t),0)':s=44100:d=20",
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', out]);
    const { readFile } = await import('node:fs/promises');
    return readFile(out);
  });
  const inicio = await createAnimatedSticker(video, { withAudio: true, startSeconds: 2, maxSeconds: 3 });
  assert.equal(inicio.audioSilent, false);
  assert.ok(Math.abs(inicio.durationMs - 3000) < 200, `duración ${inicio.durationMs}`);
  assert.equal(inicio.startSeconds, 2);
  assert.equal(inicio.trimmed, true);

  const fim = await createAnimatedSticker(video, { withAudio: true, startSeconds: 15 });
  assert.equal(fim.audioSilent, true, 'después de los 10 s el audio está en silencio: el salto funcionó');
  assert.ok(Math.abs(fim.durationMs - 5000) < 250, `duración ${fim.durationMs} (solo quedan 5 s)`);
  assert.equal(fim.trimmed, false);

  await assert.rejects(createAnimatedSticker(video, { startSeconds: 25 }), /solo tiene 0:20/);
});
