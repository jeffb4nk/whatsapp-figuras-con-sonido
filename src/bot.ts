import { mkdir } from 'node:fs/promises';
import makeWASocket, {
  DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, jidDecode, normalizeMessageContent, useMultiFileAuthState,
  type WAMessage, type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { findMedia, findMessageLink, formatTime, HELP_TEXT, messageText, parseClip, parseCommand, parseFit, allowedNumberWarnings, phoneVariants, type Command } from './commands.js';
import { createAnimatedSticker, createStaticSticker, MAX_INPUT_BYTES, MAX_SECONDS, type StickerResult } from './convert.js';
import { checkTools, ConversionError, ToolError } from './ffmpeg.js';
import { downloadFromLink, LinkError, PLATFORM_NAME, youtubeStart, type FoundLink, type LinkClip } from './link-download.js';
import { JobQueue, TimeoutError } from './queue.js';
import { markConnected, setQr, startQrPage } from './qr-page.js';
import { sendSoundSticker } from './sound-sticker.js';

// ---------------------------------------------------------------- configuración (.env)
const AUTH_DIR = process.env.AUTH_DIR || './sessao';
const QR_PORT = Number(process.env.QR_PORT || 3999);
/** Número del bot (código de país + área + número, solo dígitos) para vincular por código en vez de QR. Vacío = usa QR. */
const PAIRING_NUMBER = (process.env.PAIRING_NUMBER ?? '').replace(/\D/g, '');
/** Números (código de país + área + número, solo dígitos) que pueden usar el bot. Vacío = cualquier persona. */
const ALLOWED_LIST = (process.env.ALLOWED_NUMBERS ?? '').split(/[,;\s]+/).filter(n => /\d/.test(n));
const ALLOWED = new Set(ALLOWED_LIST.flatMap(phoneVariants));
/** Nombre que se muestra al tocar la figura (metadatos EXIF). */
const STICKER_META = { packName: process.env.STICKER_PACK_NAME ?? 'Creada por Dexter', publisher: process.env.STICKER_PUBLISHER ?? '' };
/** DEBUG=true registra la llegada de cada mensaje y el tiempo de cada etapa (sin contenido; de números, solo los 4 últimos dígitos de quien fue rechazado). */
const DEBUG = process.env.DEBUG === 'true';
const MAX_PENDING = Number(process.env.MAX_PENDING || 5);
const MAX_AGE_SECONDS = 5 * 60;

const logger = pino({ level: process.env.LOG_LEVEL || 'silent' });
let socket: WASocket;
let reconnectAttempt = 0;
let reconnectTimer: NodeJS.Timeout | undefined;
let stopping = false;

const log = (...parts: unknown[]) => console.log(`[${new Date().toLocaleTimeString('es-VE')}]`, ...parts);
const logError = (...parts: unknown[]) => console.error(`[${new Date().toLocaleTimeString('es-VE')}]`, ...parts);

const queue = new JobQueue(MAX_PENDING, 3 * 60_000, error => logError('Pedido interrumpido:', error));

// ---------------------------------------------------------------- utilidades

const handled = new Set<string>();
function firstTime(message: WAMessage): boolean {
  const id = `${message.key.remoteJid}|${message.key.id}`;
  if (handled.has(id)) return false;
  handled.add(id);
  if (handled.size > 2000) handled.delete(handled.values().next().value!);
  return true;
}

/** Teléfono de quien mandó el mensaje, resolviendo el formato @lid cuando hace falta. */
async function senderPhone(message: WAMessage): Promise<string | undefined> {
  const key = message.key;
  const group = key.remoteJid?.endsWith('@g.us');
  const candidates = group ? [key.participantAlt, key.participant] : [key.remoteJidAlt, key.remoteJid];
  for (const jid of candidates) if (jid?.endsWith('@s.whatsapp.net')) return jidDecode(jid)?.user;
  const lid = candidates.find(jid => jid?.endsWith('@lid'));
  if (lid) {
    const pn = await socket.signalRepository.lidMapping.getPNForLID(lid).catch(() => null);
    if (pn) return jidDecode(pn)?.user;
  }
  return undefined;
}

async function allowed(message: WAMessage): Promise<boolean> {
  if (message.key.fromMe || !ALLOWED.size) return true;
  const phone = await senderPhone(message);
  const ok = !!phone && ALLOWED.has(phone);
  if (!ok && DEBUG) log(`[rechazado] remitente ${phone ? `…${phone.slice(-4)} (${phone.length} dígitos) no está en ALLOWED_NUMBERS` : 'sin número conocido (solo @lid, sin mapa a teléfono)'}`);
  return ok;
}

async function reply(message: WAMessage, text: string): Promise<void> {
  await socket.sendMessage(message.key.remoteJid!, { text }, { quoted: message }).catch(error => logError('No pude responder:', error));
}

async function react(message: WAMessage, emoji: string): Promise<void> {
  await socket.sendMessage(message.key.remoteJid!, { react: { text: emoji, key: message.key } }).catch(() => {});
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Reintenta una vez (red inestable, subida caída). Los errores de conversión no se repiten. */
async function retryOnce<T>(work: () => Promise<T>, label: string): Promise<T> {
  try { return await work(); }
  catch (error) {
    if (error instanceof ConversionError) throw error;
    logError(`${label} falló, intentando de nuevo:`, error instanceof Error ? error.message : error);
    await wait(1500);
    return work();
  }
}

class DownloadError extends Error {}

async function download(source: WAMessage): Promise<Buffer> {
  try {
    const buffer = await retryOnce(() => downloadMediaMessage(source, 'buffer',
      { options: { signal: AbortSignal.timeout(60_000) } }, { logger, reuploadRequest: socket.updateMediaMessage }), 'Descarga');
    if (buffer.length > MAX_INPUT_BYTES) throw new ConversionError('El archivo supera los 16 MB.');
    return buffer;
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    throw new DownloadError(error instanceof Error ? error.message : String(error));
  }
}

/** Texto amigable para cada tipo de falla. */
function friendlyError(error: unknown): string {
  if (error instanceof ConversionError) return `No pude crear la figura: ${error.message}`;
  if (error instanceof LinkError) return error.message;
  if (error instanceof DownloadError) return 'No pude descargar el archivo de WhatsApp (puede haber expirado). Reenvía el video e intenta de nuevo.';
  if (error instanceof TimeoutError) return 'Tardó demasiado en procesar. Prueba con un video más corto o más liviano.';
  if (error instanceof ToolError && /no se encontró/.test(error.message)) return 'El bot no tiene FFmpeg instalado. Avisa a quien lo administra.';
  return 'Algo salió mal al crear la figura. Intenta de nuevo o con otro archivo.';
}

// ---------------------------------------------------------------- pedidos

async function sendPlainSticker(message: WAMessage, result: StickerResult): Promise<void> {
  await retryOnce(() => socket.sendMessage(message.key.remoteJid!,
    { sticker: result.sticker, isAnimated: result.animated, width: 512, height: 512 }, { quoted: message }), 'Envío de la figura');
}

/** Intenta la figura con sonido; devuelve un aviso si tuvo que usar la versión sin sonido. */
async function trySoundSticker(message: WAMessage, media: { gif: boolean }, result: StickerResult): Promise<{ sent: boolean; notice?: string }> {
  if (!result.hasAudio) return { sent: false, notice: media.gif ? 'El GIF no tiene sonido, así que la mandé sin sonido.' : 'Este video no tiene audio, así que la mandé sin sonido.' };
  if (result.audioSilent) return { sent: false, notice: 'El audio de este video está en silencio, así que la mandé sin sonido.' };
  if (!result.audio) {
    logError('Falló la extracción del audio:', result.audioError);
    return { sent: false, notice: 'No pude extraer el audio de este video, así que la mandé sin sonido.' };
  }
  try {
    await retryOnce(() => sendSoundSticker(socket, message.key.remoteJid!,
      { sticker: result.sticker, audio: result.audio!, durationMs: result.durationMs, quoted: message }), 'Envío con sonido');
    return { sent: true };
  } catch (error) {
    logError('Falló el envío con sonido:', error);
    return { sent: false, notice: 'WhatsApp rechazó la versión con sonido, así que la mandé sin sonido.' };
  }
}

async function linkDownload(link: FoundLink, maxBytes: number, clip: LinkClip) {
  return downloadFromLink(link, { maxBytes, clip, log: DEBUG ? m => log(`[enlace] ${m}`) : undefined });
}

/** Aviso sobre el fragmento usado ("Usé de 0:42 a 0:52."), cuando no fue el video completo desde el inicio. */
function clipNotice(result: StickerResult, startOffset: number, explicit: boolean): string | undefined {
  const start = startOffset + (result.startSeconds ?? 0);
  const end = start + (result.clipSeconds ?? result.durationMs / 1000);
  if (explicit || start > 0) return `Usé el fragmento de ${formatTime(start)} a ${formatTime(end)}.`;
  if (result.trimmed) return 'Usé solo los primeros 10 segundos. Para otro fragmento, manda por ejemplo *!som 0:42*.';
  return undefined;
}

async function handle(command: Command, text: string, message: WAMessage): Promise<void> {
  if (command === 'ajuda') { await reply(message, HELP_TEXT); return; }
  const media = findMedia(message);
  const link = media ? undefined : findMessageLink(message);
  if (!media && !link) {
    await reply(message, command === 'som'
      ? 'Manda un video con la leyenda *!som*, responde a un video con *!som*, o manda *!som <enlace>* de TikTok, Instagram o YouTube.'
      : 'Manda una foto, video o GIF con la leyenda *!fig*, responde a uno de ellos con *!fig*, o manda *!fig <enlace>*.');
    return;
  }
  if (media && media.fileLength > MAX_INPUT_BYTES) { await reply(message, 'Este archivo supera los 16 MB. Recorta el video o manda uno más pequeño.'); return; }

  // Fragmento: "!som 0:42" / "!som 0:42-0:47"; si no, el tiempo del enlace de YouTube (?t=42), si hay.
  const parsedClip = parseClip(text);
  if (parsedClip && 'error' in parsedClip) { await reply(message, parsedClip.error); return; }
  const linkStart = link?.platform === 'youtube' ? youtubeStart(link.url) : undefined;
  const clip = parsedClip ?? (linkStart ? { start: linkStart } : undefined);
  const clipSeconds = Math.min(MAX_SECONDS, clip?.seconds ?? MAX_SECONDS);

  const started = performance.now();
  const steps: string[] = [];
  await react(message, '⏳');
  try {
    const fit = parseFit(text);
    let input: Buffer;
    // Cuánto del inicio ya se saltó en el origen (el enlace descargó solo el fragmento).
    let startOffset = 0;
    if (media) input = await download(media.message);
    else {
      const t0 = performance.now();
      const video = await linkDownload(link!, MAX_INPUT_BYTES, { start: clip?.start ?? 0, seconds: clipSeconds });
      input = video.buffer;
      if (video.startApplied) startOffset = clip?.start ?? 0;
      steps.push(`enlace ${PLATFORM_NAME[link!.platform]} ${Math.round(performance.now() - t0)}ms`);
    }
    if (media?.kind === 'image') {
      const result = await createStaticSticker(input, fit, STICKER_META);
      await sendPlainSticker(message, result);
      if (command === 'som') await reply(message, 'La foto no tiene sonido 🙂 Mandé una figura normal.');
      await react(message, '✅');
      log(`!${command} foto ok en ${((performance.now() - started) / 1000).toFixed(1)} s`);
      return;
    }

    const result = await createAnimatedSticker(input, {
      fit, meta: STICKER_META, withAudio: command === 'som',
      startSeconds: (clip?.start ?? 0) - startOffset, maxSeconds: clipSeconds,
      onStep: DEBUG ? (step, ms) => steps.push(`${step} ${Math.round(ms)}ms`) : undefined,
    });
    const notices: string[] = [];
    const clipText = clipNotice(result, startOffset, !!parsedClip);
    if (clipText) notices.push(clipText);

    let withSound = false;
    if (command === 'som') {
      const sound = await trySoundSticker(message, { gif: media?.gif ?? false }, result);
      withSound = sound.sent;
      if (sound.notice) notices.push(sound.notice);
    }
    if (!withSound) await sendPlainSticker(message, result);
    await react(message, withSound ? '🔊' : '✅');
    if (notices.length) await reply(message, notices.join('\n'));
    log(`!${command}${link ? ` (enlace ${PLATFORM_NAME[link.platform]})` : ''} ${withSound ? 'con sonido' : 'sin sonido'} ok en ${((performance.now() - started) / 1000).toFixed(1)} s` +
      ` (${Math.round(result.sticker.length / 1024)} KB)${steps.length ? ` — ${steps.join(', ')}` : ''}`);
  } catch (error) {
    logError(`!${command} falló en ${((performance.now() - started) / 1000).toFixed(1)} s:`, error);
    await react(message, '❌');
    await reply(message, friendlyError(error));
  }
}

function logArrival(type: string, message: WAMessage): void {
  const chat = message.key.remoteJid?.split('@')[1] ?? '?';
  const content = normalizeMessageContent(message.message);
  const kinds = content ? Object.keys(content).filter(k => k !== 'messageContextInfo').join(',') : '(sin contenido)';
  const age = message.messageTimestamp ? Math.round(Date.now() / 1000 - Number(message.messageTimestamp)) : '?';
  log(`[llegó] upsert=${type} chat=@${chat} deMi=${!!message.key.fromMe} tipo=${kinds}` +
    `${message.messageStubType ? ` stub=${message.messageStubType}` : ''} edad=${age}s comando=${parseCommand(messageText(content)) ?? '-'}`);
}

async function onMessage(message: WAMessage): Promise<void> {
  if (!message.message || message.key.remoteJid === 'status@broadcast') return;
  const sentAt = Number(message.messageTimestamp ?? 0);
  if (sentAt && Date.now() / 1000 - sentAt > MAX_AGE_SECONDS) return; // no procesa mensajes antiguos al reconectar
  const text = messageText(normalizeMessageContent(message.message));
  const command = parseCommand(text);
  if (!command || !firstTime(message)) return;
  if (!(await allowed(message))) return;

  const owner = `${message.key.remoteJid}|${message.key.participant ?? ''}|${message.key.fromMe ? 'yo' : ''}`;
  const result = queue.add(owner, () => handle(command, text, message));
  if (result.status === 'full') await reply(message, 'Tengo muchos pedidos ahora. Intenta de nuevo en un minuto.');
  else if (result.status === 'duplicate') await reply(message, 'Todavía estoy haciendo tu pedido anterior. Espera a que llegue y manda de nuevo.');
  else if (result.position > 1) await reply(message, `En la fila: eres el ${result.position}º. ¡Ya sale!`);
}

// ---------------------------------------------------------------- conexión

async function connect(): Promise<void> {
  await mkdir(AUTH_DIR, { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const latest = await fetchLatestBaileysVersion().catch(error => {
    logError('No pude obtener la versión más reciente de WhatsApp; usaré la incluida:', error instanceof Error ? error.message : error);
    return undefined;
  });
  const current = makeWASocket({ ...(latest ? { version: latest.version } : {}), auth: state, logger, markOnlineOnConnect: false, syncFullHistory: false });
  socket = current;
  current.ev.on('creds.update', () => { saveCreds().catch(error => logError('No pude guardar la sesión:', error)); });
  const pairingMode = PAIRING_NUMBER.length > 0 && !state.creds.registered;
  let pairingRequested = false;
  let pairingFailed = false;
  current.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      if (pairingMode && !pairingFailed) {
        if (!pairingRequested) {
          pairingRequested = true;
          current.requestPairingCode(PAIRING_NUMBER).then(code => {
            console.log(`\nCódigo de vinculación: ${code}`);
            console.log('En el celular: WhatsApp › Configuración › Dispositivos vinculados › Vincular con número de teléfono');
            console.log('Escribe el código de arriba (expira en pocos minutos).\n');
          }).catch(error => {
            pairingFailed = true;
            logError('No pude generar el código de vinculación; mostraré el QR:', error instanceof Error ? error.message : error);
          });
        }
        return;
      }
      setQr(qr);
      startQrPage(QR_PORT, { open: process.env.ABRIR_QR === 'true' });
      console.log('\nEscanea el QR en WhatsApp: Configuración › Dispositivos vinculados › Vincular un dispositivo');
      console.log(`(o abre http://localhost:${QR_PORT} para ver el QR como imagen)\n`);
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') {
      reconnectAttempt = 0;
      markConnected();
      log(`Bot conectado. Comandos: !som, !fig, !ayuda. ${ALLOWED.size ? `Habilitado para ${ALLOWED_LIST.length} número(s).` : 'Habilitado para todos.'}`);
    }
    if (connection === 'close' && !stopping && socket === current) {
      const status = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
      if (status === DisconnectReason.loggedOut) {
        logError(`El celular desconectó el bot. Borra la carpeta "${AUTH_DIR}" y ejecuta de nuevo para generar otro QR o código.`);
        process.exit(1);
      }
      if (status === DisconnectReason.connectionReplaced) {
        logError('Otra copia del bot abrió esta misma sesión. Cierra la otra antes de ejecutar esta.');
        process.exit(1);
      }
      if (status === DisconnectReason.forbidden) {
        logError('WhatsApp rechazó la conexión (403). El número puede haber sido bloqueado.');
        process.exit(1);
      }
      const delay = status === DisconnectReason.restartRequired ? 500 : Math.min(60_000, 1000 * 2 ** Math.min(reconnectAttempt++, 6));
      log(`La conexión se cayó (código ${status ?? '?'}). Intentando de nuevo en ${(delay / 1000).toFixed(1)} s.`);
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => { connect().catch(error => logError('Falló la reconexión:', error)); }, delay);
    }
  });
  current.ev.on('messages.upsert', ({ messages, type }) => {
    for (const message of messages) {
      if (DEBUG) logArrival(type, message);
      if (type !== 'notify' && type !== 'append') continue;
      onMessage(message).catch(error => logError('Error al leer un mensaje:', error));
    }
  });
}

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  log(`${signal} recibido: terminando el pedido en curso antes de salir...`);
  clearTimeout(reconnectTimer);
  await Promise.race([queue.idle(), wait(15_000)]);
  socket?.end(undefined);
  process.exit(0);
}

process.on('SIGINT', () => { void shutdown('SIGINT'); });
process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
process.on('unhandledRejection', error => logError('Error no controlado:', error));

const problems = await checkTools();
for (const warning of allowedNumberWarnings(ALLOWED_LIST)) console.warn(`⚠️  ALLOWED_NUMBERS: ${warning}`);
if (problems.length) {
  console.error('El bot no puede iniciar:\n- ' + problems.join('\n- '));
  console.error('Instala un FFmpeg completo (ej.: https://www.gyan.dev/ffmpeg/builds/ en Windows, "apt install ffmpeg" en Linux, "brew install ffmpeg" en macOS).');
  process.exit(1);
}
await connect();
