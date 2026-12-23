import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';

/** Error con un mensaje listo para mostrar al usuario en WhatsApp. */
export class ConversionError extends Error {}

/** Falla interna de una herramienta (FFmpeg/ffprobe). El mensaje es técnico, solo para el log. */
export class ToolError extends Error {}

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

export type RunResult = { stdout: string; stderr: string };

/** Ejecuta un programa sin shell, con tiempo límite. */
export function runFull(file: string, args: string[], timeoutMs = 60_000): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) { resolve({ stdout, stderr }); return; }
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') reject(new ToolError(`No se encontró "${file}". Instala FFmpeg y colócalo en el PATH.`));
        else if ((error as { killed?: boolean }).killed) reject(new ToolError(`${file} superó el tiempo límite (${timeoutMs / 1000} s).`));
        else reject(new ToolError(`${file} falló: ${String(stderr || error.message).trim().slice(-500)}`));
      });
  });
}

export const ffmpeg = (args: string[], timeoutMs?: number) =>
  runFull(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...args], timeoutMs);

/** Ejecuta tareas con como máximo `limit` al mismo tiempo, manteniendo el orden de los resultados. */
export async function mapLimit<T, R>(items: T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; results[i] = await work(items[i]!, i); }
  });
  await Promise.all(workers);
  return results;
}

/** Cuántos procesos de FFmpeg correr en paralelo (el encoder de WebP usa un núcleo cada uno). */
export const PARALLEL = Math.max(1, Math.min(4, availableParallelism()));

/** Crea una carpeta temporal, la entrega a `work` y borra todo al final. */
export async function withTempDir<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'figura-sonido-'));
  try { return await work(dir); }
  finally { await rm(dir, { recursive: true, force: true, maxRetries: 3 }); }
}

export type MediaInfo = { hasVideo: boolean; hasAudio: boolean; durationSec?: number; width?: number; height?: number; fps?: number };

export async function probe(path: string): Promise<MediaInfo> {
  let out: string;
  try {
    out = (await runFull(FFPROBE, ['-v', 'error', '-show_entries',
      'format=duration:stream=codec_type,width,height,avg_frame_rate', '-of', 'json', path], 20_000)).stdout;
  } catch (error) {
    if (error instanceof ToolError && /no se encontró/.test(error.message)) throw error;
    throw new ConversionError('No pude leer este archivo. Puede estar corrupto o en un formato no compatible.');
  }
  const data = JSON.parse(out) as {
    streams?: { codec_type?: string; width?: number; height?: number; avg_frame_rate?: string }[];
    format?: { duration?: string };
  };
  const video = data.streams?.find(s => s.codec_type === 'video');
  const duration = Number(data.format?.duration);
  const [num, den] = (video?.avg_frame_rate ?? '').split('/').map(Number);
  const fps = num && den ? num / den : undefined;
  return {
    hasVideo: !!video,
    hasAudio: !!data.streams?.some(s => s.codec_type === 'audio'),
    durationSec: Number.isFinite(duration) && duration > 0 ? duration : undefined,
    width: video?.width,
    height: video?.height,
    fps: fps && Number.isFinite(fps) && fps > 0 && fps < 1000 ? fps : undefined,
  };
}

/**
 * Comprueba al iniciar si el FFmpeg instalado tiene lo que el bot necesita.
 * Devuelve la lista de problemas (vacía = todo bien).
 */
export async function checkTools(): Promise<string[]> {
  const problems: string[] = [];
  try {
    const { stdout } = await runFull(FFMPEG, ['-hide_banner', '-encoders'], 20_000);
    for (const encoder of ['libwebp_anim', 'libwebp', 'libopus', 'libx264'])
      if (!new RegExp(`\\s${encoder}\\s`).test(stdout)) problems.push(`El FFmpeg instalado no tiene el encoder "${encoder}".`);
  } catch (error) { problems.push(error instanceof Error ? error.message : String(error)); }
  try { await runFull(FFPROBE, ['-version'], 20_000); }
  catch (error) { problems.push(error instanceof Error ? error.message : String(error)); }
  return problems;
}
