import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConversionError, ffmpeg, withTempDir } from './ffmpeg.js';

/**
 * Obtiene el video de un enlace de TikTok, Instagram o YouTube para convertirlo en figura (`!som <enlace>`, `!fig <enlace>`).
 *
 * Cada plataforma tiene una lista de "fuentes" (bibliotecas JS) que se intentan en orden: esos
 * scrapers se rompen de vez en cuando, así que si uno falla el siguiente toma el relevo. Por último,
 * si `yt-dlp` está instalado, también entra como respaldo.
 */

export type Platform = 'tiktok' | 'instagram' | 'youtube';
export type FoundLink = { url: string; platform: Platform };
/** `startApplied`: el archivo ya comienza en el inicio pedido (se cortó en el origen), así que la conversión no debe saltar de nuevo. */
export type LinkVideo = { buffer: Buffer; platform: Platform; title?: string; trimmed: boolean; startApplied: boolean };
/** Fragmento a buscar cuando el video es demasiado grande para descargar completo. */
export type LinkClip = { start: number; seconds: number };

const PATTERNS: [Platform, RegExp][] = [
  ['tiktok', /https?:\/\/(?:[a-z0-9-]+\.)?tiktok\.com\/[^\s]+/i],
  ['instagram', /https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\/(?:[^\s/]+\/)?(?:reels?|p|tv)\/[^\s]+/i],
  ['youtube', /https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?[^\s]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)[^\s]+/i],
];

export const PLATFORM_NAME: Record<Platform, string> = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube' };

/** Primer enlace de TikTok, Instagram o YouTube en el texto. */
export function findLink(text: string): FoundLink | undefined {
  let best: (FoundLink & { index: number }) | undefined;
  for (const [platform, re] of PATTERNS) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.index)) best = { url: m[0].replace(/[)\].,!?>]+$/, ''), platform, index: m.index };
  }
  return best && { url: best.url, platform: best.platform };
}

export function youtubeId(url: string): string | undefined {
  return /(?:v=|youtu\.be\/|shorts\/|live\/|embed\/)([\w-]{11})/.exec(url)?.[1];
}

/** Tiempo de inicio que trae el enlace de YouTube ("Compartir › Empezar en"): ?t=42, t=42s, t=1m2s, start=42. */
export function youtubeStart(url: string): number | undefined {
  const value = /[?&#](?:t|start)=([\dhms]+)/i.exec(url)?.[1]?.toLowerCase();
  if (!value) return undefined;
  if (/^\d+s?$/.test(value)) return Number(value.replace('s', ''));
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!m || !value) return undefined;
  const seconds = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  return seconds || undefined;
}

/** El enlace se encontró, pero ninguna fuente pudo obtener el video. Mensaje listo para el usuario. */
export class LinkError extends Error {}

class TooBigError extends Error {}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
type Candidate = { url: string; title?: string; headers?: Record<string, string>; audioUrl?: string };
type Source = { name: string; resolve: (link: string) => Promise<Candidate[]> };

function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}: tiempo agotado`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

const nonEmpty = (urls: (string | undefined | null)[]) => urls.filter((u): u is string => typeof u === 'string' && /^https?:\/\//.test(u));

// ---------------------------------------------------------------- fuentes por plataforma

const SOURCES: Record<Platform, Source[]> = {
  tiktok: [
    {
      name: 'tiktok-api-dl v1',
      async resolve(link) {
        const { default: tt } = await import('@tobyg74/tiktok-api-dl');
        const r = await tt.Downloader(link, { version: 'v1' });
        if (r.status !== 'success' || !r.result) throw new Error(r.message ?? 'sin resultado');
        if (r.result.type === 'image') throw new LinkError('Ese TikTok es una publicación de fotos, no un video.');
        return nonEmpty(r.result.video?.playAddr ?? []).map(url => ({ url, title: r.result!.desc, headers: { Referer: 'https://www.tiktok.com/' } }));
      },
    },
    {
      name: 'tiktok-api-dl v2',
      async resolve(link) {
        const { default: tt } = await import('@tobyg74/tiktok-api-dl');
        const r = await tt.Downloader(link, { version: 'v2' });
        if (r.status !== 'success' || !r.result) throw new Error(r.message ?? 'sin resultado');
        return nonEmpty(r.result.video?.playAddr ?? []).map(url => ({ url, title: r.result!.desc }));
      },
    },
  ],
  instagram: [
    {
      // Página pública de embed: no pide sesión y suele traer el video_url del reel/post público.
      name: 'instagram-embed',
      async resolve(link) {
        const match = /\/(reel|reels|p|tv)\/([A-Za-z0-9_-]+)/.exec(link);
        if (!match) throw new LinkError('No reconocí ese enlace de Instagram.');
        const kind = match[1] === 'reels' ? 'reel' : match[1];
        const res = await fetch(`https://www.instagram.com/${kind}/${match[2]}/embed/`, {
          headers: { 'User-Agent': 'Mozilla/5.0' }, redirect: 'follow', signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const html = await res.text();
        const normalized = html.replace(/\\\\/g, '\\').replace(/\\"/g, '"').replace(/\\\//g, '/');
        const video = /"video_url"\s*:\s*"(https:[^"]+)"/.exec(normalized);
        if (!video) throw new Error('sin video_url en la página embed');
        const url = JSON.parse(`"${video[1]}"`) as string;
        return [{ url, headers: { Referer: 'https://www.instagram.com/' } }];
      },
    },
    {
      name: 'instagram-url-direct',
      async resolve(link) {
        const { instagramGetUrl } = await import('instagram-url-direct');
        const r = await instagramGetUrl(link, { retries: 1, delay: 500 });
        const videos = r.media_details.filter(m => m.type === 'video').map(m => m.url);
        if (!videos.length && r.media_details.length) throw new LinkError('Esa publicación de Instagram solo tiene fotos, no un video.');
        return nonEmpty(videos).map(url => ({ url, title: r.post_info?.caption }));
      },
    },
  ],
  youtube: [
    {
      // Prueba primero los formatos juntos (video+audio) y, si no hay, combina video y audio separados del cliente IOS.
      name: 'youtubei.js',
      async resolve(link) {
        const id = youtubeId(link);
        if (!id) throw new LinkError('No reconocí ese enlace de YouTube.');
        const { Innertube, Log } = await import('youtubei.js');
        Log.setLevel(Log.Level.NONE);
        const yt = await Innertube.create({ retrieve_player: false });
        for (const client of ['ANDROID', 'MWEB', 'IOS', 'WEB'] as const) {
          const info = await yt.getBasicInfo(id, { client }).catch(() => undefined);
          const data = info?.streaming_data;
          const combined = (data?.formats ?? [])
            .filter(f => f.url && f.has_audio !== false && f.mime_type?.startsWith('video/mp4'));
          if (combined.length) return combined.map(f => ({ url: f.url!, title: info?.basic_info.title }));
          const videos = (data?.adaptive_formats ?? [])
            .filter(f => f.url && f.mime_type?.startsWith('video/mp4') && f.width && f.height);
          const audios = (data?.adaptive_formats ?? [])
            .filter(f => f.url && f.mime_type?.startsWith('audio/'));
          if (videos.length && audios.length) {
            const video = videos
              .filter(f => (f.height ?? 0) <= 720)
              .sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.bitrate ?? 0) - (a.bitrate ?? 0))[0]
              ?? videos.sort((a, b) => (a.height ?? 0) - (b.height ?? 0))[0]!;
            const audio = audios.sort((a, b) => (a.bitrate ?? 0) - (b.bitrate ?? 0))[0]!;
            return [{ url: video.url!, audioUrl: audio.url!, title: info?.basic_info.title }];
          }
        }
        throw new Error('ningún formato con audio');
      },
    },
  ],
};

// ---------------------------------------------------------------- download

/** Descarga un archivo, abandonando si supera `maxBytes`. */
async function fetchLimited(c: Candidate, maxBytes: number): Promise<Buffer> {
  const res = await fetch(c.url, { headers: { 'User-Agent': UA, ...c.headers }, redirect: 'follow', signal: AbortSignal.timeout(90_000) });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (/text\/html|application\/json/.test(type)) throw new Error(`la respuesta no es un video (${type})`);
  const length = Number(res.headers.get('content-length') ?? 0);
  if (length > maxBytes) { await res.body.cancel(); throw new TooBigError(); }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > maxBytes) throw new TooBigError();
    chunks.push(Buffer.from(chunk));
  }
  if (total < 10_000) throw new Error(`archivo demasiado pequeño (${total} bytes)`);
  return Buffer.concat(chunks);
}

/**
 * Obtiene solo el fragmento pedido directo del enlace, sin descargar el video completo (para la figura).
 * Del comienzo, copia sin recodificar (rápido). Del medio, recodifica el pedacito: copiar empezaría
 * en el cuadro clave anterior, segundos antes del punto pedido.
 */
async function fetchClip(c: Candidate, clip: LinkClip, maxBytes: number): Promise<Buffer> {
  return withTempDir(async dir => {
    const out = join(dir, 'corte.mp4');
    const headers = Object.entries(c.headers ?? {}).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    const input = ['-protocol_whitelist', 'https,tls,tcp', '-user_agent', UA, ...(headers ? ['-headers', headers] : [])];
    const seek = [...(clip.start > 0 ? ['-ss', clip.start.toFixed(3)] : []), '-t', clip.seconds.toFixed(3)];
    // Solo HTTPS: aunque una fuente devuelva una dirección rara (file:, concat:, http:, etc.), FFmpeg no la abre.
    if (c.audioUrl) {
      await ffmpeg([...input, ...seek, '-i', c.url, ...input, ...seek, '-i', c.audioUrl,
        '-map', '0:v:0', '-map', '1:a:0?',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out], 120_000);
    } else {
      await ffmpeg([...input, ...seek, '-i', c.url, '-map', '0:v:0', '-map', '0:a:0?',
        ...(clip.start > 0 ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16', '-c:a', 'aac', '-b:a', '160k'] : ['-c', 'copy']),
        '-movflags', '+faststart', out], 120_000);
    }
    const buffer = await readFile(out);
    if (buffer.length > maxBytes) throw new TooBigError();
    return buffer;
  });
}

function hasYtDlp(): Promise<boolean> {
  return new Promise(resolve => execFile(process.env.YTDLP_PATH || 'yt-dlp', ['--version'], { timeout: 10_000 }, error => resolve(!error)));
}

/** Respaldo final: yt-dlp (si está instalado). */
async function viaYtDlp(link: string, maxBytes: number, clip?: LinkClip): Promise<Buffer> {
  return withTempDir(async dir => {
    const args = ['--no-playlist', '--no-warnings', '-q', '--max-filesize', String(maxBytes),
      '-f', 'b[ext=mp4][vcodec!=none][acodec!=none]/b[vcodec!=none][acodec!=none]/b',
      ...(clip ? ['--download-sections', `*${clip.start}-${clip.start + clip.seconds}`, ...(clip.start > 0 ? ['--force-keyframes-at-cuts'] : [])] : []),
      '-o', join(dir, 'video.%(ext)s'), link];
    await new Promise<void>((resolve, reject) => execFile(process.env.YTDLP_PATH || 'yt-dlp', args,
      { timeout: 180_000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 },
      (error, _out, stderr) => error ? reject(new Error(String(stderr || error.message).trim().slice(-300))) : resolve()));
    const file = (await readdir(dir)).find(f => f.startsWith('video.') && !f.endsWith('.part'));
    if (!file) throw new TooBigError();
    return readFile(join(dir, file));
  });
}

export type LinkDownloadOptions = {
  /** Tamaño máximo aceptado. */
  maxBytes: number;
  /** Para la figura: si el video es grande, toma solo este fragmento en vez de rechazarlo. */
  clip?: LinkClip;
  log?: (message: string) => void;
};

export async function downloadFromLink(link: FoundLink, options: LinkDownloadOptions): Promise<LinkVideo> {
  const { maxBytes, clip, log = () => {} } = options;
  let tooBig = false;
  let userError: LinkError | undefined;

  for (const source of SOURCES[link.platform]) {
    let candidates: Candidate[];
    try {
      candidates = await withTimeout(source.resolve(link.url), 45_000, source.name);
      if (!candidates.length) throw new Error('ningún video en el resultado');
    } catch (error) {
      if (error instanceof LinkError) { userError ??= error; continue; }
      log(`${source.name} falló: ${error instanceof Error ? error.message : error}`);
      continue;
    }
    for (const candidate of candidates.slice(0, 3)) {
      try {
        if (candidate.audioUrl) {
          const useClip = clip ?? { start: 0, seconds: 10 };
          return { buffer: await fetchClip(candidate, useClip, maxBytes), platform: link.platform, title: candidate.title, trimmed: true, startApplied: true };
        }
        return { buffer: await fetchLimited(candidate, maxBytes), platform: link.platform, title: candidate.title, trimmed: false, startApplied: false };
      } catch (error) {
        if (error instanceof TooBigError) {
          tooBig = true;
          if (clip) {
            try {
              return { buffer: await fetchClip(candidate, clip, maxBytes), platform: link.platform, title: candidate.title, trimmed: true, startApplied: true };
            } catch (cutError) { log(`${source.name}: falló el corte: ${cutError instanceof Error ? cutError.message : cutError}`); }
          }
          continue;
        }
        log(`${source.name}: falló la descarga: ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  if (userError) throw userError;
  if (await hasYtDlp()) {
    try {
      return { buffer: await viaYtDlp(link.url, maxBytes, clip), platform: link.platform, trimmed: !!clip, startApplied: !!clip };
    } catch (error) {
      if (error instanceof TooBigError) tooBig = true;
      else log(`yt-dlp falló: ${error instanceof Error ? error.message : error}`);
    }
  }

  if (tooBig) throw new ConversionError(`El video supera los ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  if (link.platform === 'instagram') throw new LinkError('No pude descargar ese video de Instagram. Instagram suele bloquear descargas sin sesión; no significa necesariamente que la publicación sea privada. Verifica que el enlace sea de un reel o post público.');
  if (link.platform === 'youtube') throw new LinkError('No pude descargar ese video de YouTube. Puede que el enlace no sea válido o que YouTube haya restringido la descarga; no significa necesariamente que el video sea privado.');
  throw new LinkError(`No pude descargar ese video de ${PLATFORM_NAME[link.platform]}. Verifica que el enlace sea correcto y el video sea público.`);
}

