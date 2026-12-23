import { readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConversionError, ffmpeg, mapLimit, PARALLEL, probe, ToolError, withTempDir } from './ffmpeg.js';
import { addStickerMetadata, inspectWebp, type StickerMetadata } from './webp.js';

/** Límites de las figuras de WhatsApp (repositorio oficial WhatsApp/stickers). */
export const STICKER_SIZE = 512;
export const MAX_STATIC_BYTES = 100_000;
export const MAX_ANIMATED_BYTES = 500_000;
export const MAX_SECONDS = 10;
export const MAX_INPUT_BYTES = 16 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 256_000;

/** Espacio reservado para el bloque EXIF con el nombre del paquete. */
const METADATA_RESERVE = 2_000;
/** Volumen máximo por debajo de esto (dBFS) cuenta como "sin sonido audible". */
const SILENCE_DB = -50;

/**
 * Cómo ocupa el video el cuadrado 512×512:
 * - `cortar` (por defecto): llena el cuadrado completo recortando el exceso en el centro, sin bordes.
 * - `inteiro`: muestra el cuadro completo, con bordes transparentes donde sobre espacio.
 */
export type FitMode = 'cortar' | 'inteiro';

export type StickerOptions = {
  fit?: FitMode;
  meta?: StickerMetadata;
  /** También extrae el audio (en paralelo con la imagen). */
  withAudio?: boolean;
  /** Empieza en este segundo del video (por defecto 0). */
  startSeconds?: number;
  /** Duración deseada (como máximo 10 s). */
  maxSeconds?: number;
  /** Recibe el tiempo de cada etapa, para medir rendimiento. */
  onStep?: (step: string, ms: number) => void;
};

export type StickerResult = {
  sticker: Buffer;
  animated: boolean;
  durationMs: number;
  /** El video era más largo que 10 s y solo se usó el comienzo. */
  trimmed: boolean;
  /** Fragmento usado, en segundos del video de origen. */
  startSeconds?: number;
  clipSeconds?: number;
  /** El archivo de origen tiene una pista de audio. */
  hasAudio: boolean;
  /** Audio Ogg/Opus listo, cuando se pidió `withAudio` y salió bien. */
  audio?: Buffer;
  /** La pista de audio existe, pero está en silencio. */
  audioSilent?: boolean;
  /** Por qué no se pudo preparar el audio (la figura en sí salió). */
  audioError?: Error;
};

/**
 * Escalones de calidad, del mejor al más liviano: [cuadros/s, calidad WebP, resolución de trabajo].
 * Por debajo de 512 el contenido se reduce y se amplía de vuelta: el archivo queda más chico y la figura
 * sigue del mismo tamaño en la pantalla.
 */
const LADDER: readonly (readonly [number, number, number])[] = [
  [15, 60, 512], [12, 50, 512], [10, 45, 448], [10, 35, 384], [8, 30, 320], [6, 25, 256], [5, 20, 192],
];

function withMetadata(webp: Buffer, meta?: StickerMetadata): Buffer {
  return meta?.packName || meta?.publisher ? addStickerMetadata(webp, meta) : webp;
}

/**
 * Salto hasta el inicio del fragmento. Antes de -i, FFmpeg salta directo cerca del punto y decodifica
 * solo desde ahí: rápido y preciso en el cuadro (porque el video se recodifica después).
 */
function seekArgs(start: number): string[] {
  return start > 0 ? ['-ss', start.toFixed(3)] : [];
}

function formatSeconds(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function checkInput(input: Buffer): void {
  if (!input.length) throw new ConversionError('El archivo llegó vacío.');
  if (input.length > MAX_INPUT_BYTES) throw new ConversionError('El archivo supera los 16 MB.');
}

/** Primera etapa: solo ajusta el encuadre (el resto queda para los escalones). */
function framingFilter(fit: FitMode, fps?: number): string {
  const S = STICKER_SIZE;
  const steps = [fps ? `fps=${fps}` : ''];
  if (fit === 'cortar') steps.push(`scale=${S}:${S}:force_original_aspect_ratio=increase:flags=lanczos`, `crop=${S}:${S}`);
  else steps.push(`scale=${S}:${S}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos`);
  steps.push('setsar=1');
  return steps.filter(Boolean).join(',');
}

/** Filtro de un escalón, aplicado sobre el intermediario ya encuadrado (ancho w × alto h). */
function stepFilter(fit: FitMode, [fps, , detail]: readonly [number, number, number], w: number, h: number, prefix = ''): string {
  const S = STICKER_SIZE;
  const steps = [prefix, `fps=${fps}`];
  if (detail < S) {
    const dw = Math.max(2, Math.round(w * detail / S / 2) * 2), dh = Math.max(2, Math.round(h * detail / S / 2) * 2);
    steps.push(`scale=${dw}:${dh}:flags=area`, `scale=${w}:${h}:flags=bicubic`);
  }
  if (fit === 'inteiro') {
    // yuva420p en todos los cuadros: los sobrantes quedan transparentes (y no negros).
    steps.push('format=rgba', `pad=${S}:${S}:(ow-iw)/2:(oh-ih)/2:color=black@0`, 'format=yuva420p');
  } else steps.push('format=yuv420p');
  return steps.filter(Boolean).join(',');
}

async function encodeWebp(source: string, output: string, filter: string, quality: number, timeoutMs = 120_000): Promise<number> {
  await ffmpeg(['-loglevel', 'error', '-i', source, '-an', '-vf', filter,
    '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', String(quality), '-compression_level', '4',
    '-loop', '0', '-f', 'webp', output], timeoutMs);
  return (await stat(output)).size;
}

/**
 * Extrae el audio del fragmento usado: Ogg/Opus mono 48 kHz (el formato de los mensajes de voz, que
 * suena en todos los dispositivos), con un fade corto en los extremos para no chaspear al repetir.
 */
async function extractAudio(source: string, start: number, seconds: number, output: string): Promise<{ audio: Buffer; silent: boolean }> {
  const fadeOut = Math.max(0, seconds - 0.12).toFixed(3);
  const { stderr } = await ffmpeg(['-loglevel', 'info', ...seekArgs(start), '-t', seconds.toFixed(3), '-i', source,
    '-map', '0:a:0', '-vn', '-sn', '-dn', '-ac', '1', '-ar', '48000',
    '-af', `afade=t=in:d=0.02,afade=t=out:st=${fadeOut}:d=0.12,volumedetect`,
    '-c:a', 'libopus', '-b:a', '64k', '-application', 'audio', '-map_metadata', '-1', '-f', 'ogg', output], 60_000);
  const audio = await readFile(output);
  if (!audio.length) throw new ConversionError('El audio salió vacío.');
  if (audio.length > MAX_AUDIO_BYTES) throw new ConversionError('El audio quedó demasiado grande.');
  const raw = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(stderr)?.[1];
  const maxVolume = raw === '-inf' ? -Infinity : Number(raw);
  return { audio, silent: raw !== undefined && maxVolume <= SILENCE_DB };
}

/** Foto → figura estática (WebP 512×512, hasta 100 KB). */
export async function createStaticSticker(input: Buffer, fit: FitMode = 'cortar', meta?: StickerMetadata): Promise<StickerResult> {
  checkInput(input);
  return withTempDir(async dir => {
    const source = join(dir, 'entrada'), output = join(dir, 'figura.webp');
    await writeFile(source, input);
    const info = await probe(source);
    if (!info.hasVideo) throw new ConversionError('No encontré una imagen en este archivo.');
    const S = STICKER_SIZE;
    const filter = fit === 'cortar'
      ? `scale=${S}:${S}:force_original_aspect_ratio=increase:flags=lanczos,crop=${S}:${S},setsar=1`
      : `scale=${S}:${S}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=${S}:${S}:(ow-iw)/2:(oh-ih)/2:color=black@0,setsar=1`;
    for (const quality of [80, 65, 50, 35, 20]) {
      await ffmpeg(['-loglevel', 'error', '-i', source, '-frames:v', '1', '-vf', filter,
        '-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', '-f', 'webp', output], 30_000);
      const sticker = withMetadata(await readFile(output), meta);
      if (sticker.length <= MAX_STATIC_BYTES) {
        inspectWebp(sticker);
        return { sticker, animated: false, durationMs: 0, trimmed: false, hasAudio: false };
      }
    }
    throw new ConversionError('No pude dejar la figura por debajo de 100 KB.');
  });
}

/**
 * Video/GIF → figura animada (WebP 512×512, en bucle, hasta 10 s y 500 KB), opcionalmente con el audio.
 *
 * Para ser rápido incluso con videos pesados:
 * 1. decodifica el video una sola vez a un intermediario de 512 px (y, en paralelo, extrae el audio);
 * 2. estima el tamaño final de cada escalón de calidad con muestras cortas, codificadas en paralelo;
 * 3. hace la codificación completa directo en el mejor escalón que debería caber (y baja uno si no cabe).
 */
export async function createAnimatedSticker(input: Buffer, options: StickerOptions = {}): Promise<StickerResult> {
  checkInput(input);
  const fit = options.fit ?? 'cortar';
  const limit = MAX_ANIMATED_BYTES - METADATA_RESERVE;
  const timed = async <T>(step: string, work: () => Promise<T>): Promise<T> => {
    const t = performance.now();
    try { return await work(); } finally { options.onStep?.(step, performance.now() - t); }
  };
  return withTempDir(async dir => {
    const source = join(dir, 'entrada'), base = join(dir, 'base.mkv');
    await writeFile(source, input);
    const info = await timed('analizar', () => probe(source));
    if (!info.hasVideo) throw new ConversionError('No encontré video en este archivo.');
    const start = Math.max(0, options.startSeconds ?? 0);
    const total = info.durationSec;
    if (total !== undefined && start > 0 && start > total - 0.2)
      throw new ConversionError(`El video solo tiene ${formatSeconds(total)}. Elige un inicio anterior a eso.`);
    const wanted = Math.min(MAX_SECONDS, options.maxSeconds ?? MAX_SECONDS);
    const seconds = Math.min(wanted, (total ?? start + wanted) - start);
    if (seconds < 0.2) throw new ConversionError('El fragmento es demasiado corto (mínimo 0,2 s).');

    // Audio en paralelo con todo el trabajo de imagen. Una falla en el audio no tumba la figura.
    const audioTask = options.withAudio && info.hasAudio
      ? timed('audio', () => extractAudio(source, start, seconds, join(dir, 'audio.ogg'))).then(
        result => ({ ...result, error: undefined }),
        (error: Error) => ({ audio: undefined, silent: false, error }))
      : undefined;

    // 1. Intermediario: encuadrado a 512, como máximo 15 cuadros/s, solo el fragmento elegido (hasta 10 s).
    const baseFps = Math.min(15, Math.round(info.fps ?? 15)) || 15;
    await timed('decodificar', () => ffmpeg(['-loglevel', 'error', ...seekArgs(start), '-t', seconds.toFixed(3), '-i', source,
      '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', framingFilter(fit, baseFps),
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '10', '-pix_fmt', 'yuv444p', base], 120_000)
      .catch((error: unknown) => {
        throw error instanceof ToolError && !/no se encontró/.test(error.message)
          ? new ConversionError('No pude leer el video. Puede estar corrupto o en un formato no compatible.') : error;
      }));
    const baseInfo = await probe(base);
    const w = baseInfo.width ?? STICKER_SIZE, h = baseInfo.height ?? STICKER_SIZE;

    // 2. Estimación: muestra de tres ventanas cortas (inicio, medio, fin), ~1,5 s de video.
    //    Búsqueda binaria por el mejor escalón que debería caber: 2–3 muestras en vez de codificar todo.
    let first = 0;
    if (seconds > 3) {
      const win = 0.5, mid = seconds / 2 - win / 2, end = seconds - win;
      // Entre comillas simples las comas son parte de la expresión, no separan filtros.
      const select = `select='between(t,0,${win})+between(t,${mid.toFixed(2)},${(mid + win).toFixed(2)})+between(t,${end.toFixed(2)},${seconds.toFixed(2)})',setpts=N/${baseFps}/TB`;
      const fitsEstimate = async (i: number) => {
        const size = await encodeWebp(base, join(dir, `muestra-${i}.webp`), stepFilter(fit, LADDER[i]!, w, h, select), LADDER[i]![1], 60_000);
        return size * seconds / (3 * win) <= limit * 0.85;
      };
      // Dos rondas de dos muestras en paralelo (7 escalones):
      //   1ª: escalones 1 y 4. Si el 1 cabe, listo (videos livianos terminan aquí).
      //   2ª: escalones 2 y 3 (si el 4 cabe) o 5 y 6 (si no); el 7 es el último recurso.
      first = await timed('estimar', async () => {
        const check = (steps: number[]) => Promise.all(steps.map(fitsEstimate));
        const [top, middle] = await check([0, 3]);
        if (top) return 0;
        const [a, b] = await check(middle ? [1, 2] : [4, 5]);
        if (middle) return a ? 1 : b ? 2 : 3;
        return a ? 4 : b ? 5 : 6;
      });
    }

    // 3. Codificación final en el escalón elegido; si la estimación falló, baja un escalón.
    let sticker: Buffer | undefined;
    for (let i = first; i < LADDER.length && !sticker; i++) {
      const output = join(dir, `final-${i}.webp`), step = LADDER[i]!;
      const size = await timed(`codificar (escalón ${i + 1})`, () => encodeWebp(base, output, stepFilter(fit, step, w, h), step[1]));
      if (size <= limit) sticker = withMetadata(await readFile(output), options.meta);
    }
    if (!sticker) throw new ConversionError('No pude dejar la animación por debajo de 500 KB. Prueba un fragmento más corto.');

    const webp = inspectWebp(sticker);
    if (!webp.animated || webp.frames < 2) throw new ConversionError('Este video es demasiado corto o estático para ser animación.');
    if (webp.width !== STICKER_SIZE || webp.height !== STICKER_SIZE) throw new ToolError(`La figura salió con ${webp.width}×${webp.height}.`);

    const audio = await audioTask;
    return {
      sticker, animated: true, durationMs: webp.durationMs,
      trimmed: (total ?? 0) > start + seconds + 0.05, hasAudio: info.hasAudio,
      startSeconds: start, clipSeconds: seconds,
      audio: audio?.audio, audioSilent: audio?.silent, audioError: audio?.error,
    };
  });
}
