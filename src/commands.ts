import { normalizeMessageContent, type proto, type WAMessage } from '@whiskeysockets/baileys';
import type { FitMode } from './convert.js';
import { findLink, type FoundLink } from './link-download.js';

export type Command = 'som' | 'figurinha' | 'ajuda';

const ALIASES: Record<string, Command> = {
  '!som': 'som', '!fs': 'som', '!figsom': 'som',
  '!fig': 'figurinha', '!figurinha': 'figurinha', '!f': 'figurinha', '!s': 'figurinha',
  '!ayuda': 'ajuda', '!ajuda': 'ajuda', '!help': 'ajuda', '!comandos': 'ajuda',
};

export const HELP_TEXT = [
  '*Bot de figuras con sonido* 🔊',
  '',
  '*!som* — envía un video con la leyenda !som, o responde a un video con !som.',
  '*!fig* — figura normal (sin sonido) de foto, video o GIF.',
  '*!ayuda* — muestra este mensaje.',
  '',
  'En lugar del video, puedes mandar el enlace: *!som <enlace>* o *!fig <enlace>* (TikTok, Instagram o YouTube).',
  '',
  '⏱️ *Elige el fragmento:* *!som 0:42 <enlace>* empieza en 0:42 y usa hasta 10 s. *!som 0:42-0:47 <enlace>* usa solo ese pedazo. También sirve con video enviado. En YouTube, un enlace con tiempo (?t=42) ya empieza en ese punto.',
  '',
  'La figura llena el cuadrado recortando los sobrantes. Para mantener la imagen completa, usa *!som entero* o *!fig entero*.',
  'Límites: hasta 10 segundos por figura, archivo de hasta 16 MB. Los videos enviados como documento también sirven.',
].join('\n');

/** Fragmento elegido del video, en segundos. */
export type Clip = { start: number; seconds?: number };

/** "42", "42s", "0:42", "1:02:03", "0:42.5" → segundos. */
export function parseTime(token: string): number | undefined {
  const t = token.trim().toLowerCase();
  if (/^\d+(?:[.,]\d+)?s?$/.test(t)) return Number(t.replace(/s$/, '').replace(',', '.'));
  if (!/^\d{1,2}(?::\d{1,2}){1,2}(?:[.,]\d+)?$/.test(t)) return undefined;
  const parts = t.replace(',', '.').split(':').map(Number);
  if (parts.slice(1).some(p => p >= 60)) return undefined;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

export function formatTime(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * Lee el fragmento pedido después del comando: "0:42" (inicio) o "0:42-0:47" (inicio y fin).
 * Ignora los enlaces y "entero". Devuelve un mensaje de error si el tiempo está mal.
 */
export function parseClip(text: string): Clip | { error: string } | undefined {
  const tokens = text.split(/\s+/).slice(1).filter(t => t && !/^https?:\/\//i.test(t) && !/^!?(?:inteiro|entero)$/i.test(t));
  const timeLike = tokens.find(t => /^\d[\d:.,s]*(?:-\d[\d:.,s]*)?$/i.test(t));
  if (!timeLike) return undefined;
  const [from, to] = timeLike.split('-');
  const start = parseTime(from!);
  if (start === undefined) return { error: `No entendí el tiempo "${timeLike}". Úsalo así: *!som 0:42* o *!som 0:42-0:47*.` };
  if (to === undefined) return { start };
  const end = parseTime(to);
  if (end === undefined || end <= start) return { error: `El final del fragmento debe ser posterior al inicio. Ej.: *!som 0:42-0:47*.` };
  return { start, seconds: end - start };
}

/**
 * ¿El número parece brasileño escrito sin el 55 (DDD + celular con 9, o DDD + fijo)?
 * Es una suposición: un número extranjero sin el código de país puede tener el mismo formato
 * (ej.: Rusia 7 999…, EE. UU. sin el 1). Por eso el bot avisa al iniciar cuando usa esta suposición.
 */
export function assumedBrazilian(raw: string): boolean {
  const d = raw.replace(/\D/g, '');
  return (d.length === 11 && d[2] === '9') || (d.length === 10 && /^[1-9]{2}[2-9]/.test(d));
}

/** Avisos para mostrar al iniciar: números que el bot tratará como brasileños sin el 55. */
export function allowedNumberWarnings(entries: string[]): string[] {
  return entries.filter(assumedBrazilian).map(entry => {
    const d = entry.replace(/\D/g, '');
    return `Consideré ${d} un número brasileño (+55 ${d.slice(0, 2)} ${d.slice(2)}). ` +
      'Si es de otro país, escríbelo con el código del país (ej.: 1 para EE. UU., 7 para Rusia).';
  });
}

/**
 * Formas aceptadas de un número de `ALLOWED_NUMBERS`. Brasil: completa el 55 cuando falta (DDD + número)
 * y acepta el celular con y sin el 9 delante, porque WhatsApp guarda muchos números antiguos sin él.
 */
export function phoneVariants(raw: string): string[] {
  const original = raw.replace(/\D/g, '');
  if (!original) return [];
  const digits = assumedBrazilian(original) ? `55${original}` : original;
  const variants = new Set([digits, original]);
  if (digits.startsWith('55')) {
    const ddd = digits.slice(2, 4), local = digits.slice(4);
    if (local.length === 9 && local.startsWith('9')) variants.add(`55${ddd}${local.slice(1)}`);
    if (local.length === 8 && /^[6-9]/.test(local)) variants.add(`55${ddd}9${local}`);
  }
  return [...variants];
}

/** Texto o leyenda del mensaje, ya sin los envoltorios (temporal, ver una vez, etc.). */
export function messageText(content: proto.IMessage | undefined): string {
  return (content?.conversation ?? content?.extendedTextMessage?.text ?? content?.imageMessage?.caption
    ?? content?.videoMessage?.caption ?? content?.documentMessage?.caption ?? '').trim();
}

export function parseCommand(text: string): Command | undefined {
  const first = text.split(/\s+/, 1)[0]?.toLowerCase() ?? '';
  return ALIASES[first];
}

/** `!som entero` mantiene el cuadro completo (con bordes transparentes); por defecto se recorta para llenar. */
export function parseFit(text: string): FitMode {
  return text.toLowerCase().split(/\s+/).slice(1)
    .some(t => t === 'inteiro' || t === '!inteiro' || t === 'entero' || t === '!entero') ? 'inteiro' : 'cortar';
}

export type MediaSource = { kind: 'image' | 'video'; message: WAMessage; fileLength: number; gif: boolean };

function mediaOf(content: proto.IMessage | undefined): Omit<MediaSource, 'message'> | undefined {
  if (content?.videoMessage) return { kind: 'video', fileLength: Number(content.videoMessage.fileLength ?? 0), gif: !!content.videoMessage.gifPlayback };
  if (content?.imageMessage) return { kind: 'image', fileLength: Number(content.imageMessage.fileLength ?? 0), gif: false };
  // Video o imagen mandados "como documento" (sin la compresión de WhatsApp).
  const doc = content?.documentMessage;
  const mime = doc?.mimetype ?? '';
  if (doc && (mime.startsWith('video/') || mime === 'image/gif'))
    return { kind: 'video', fileLength: Number(doc.fileLength ?? 0), gif: mime === 'image/gif' };
  if (doc && mime.startsWith('image/')) return { kind: 'image', fileLength: Number(doc.fileLength ?? 0), gif: false };
  return undefined;
}

/** Medio del propio mensaje o, si no hay, del mensaje citado. */
export function findMedia(message: WAMessage): MediaSource | undefined {
  const content = normalizeMessageContent(message.message);
  const own = mediaOf(content);
  if (own) return { ...own, message };
  const context = content?.extendedTextMessage?.contextInfo ?? content?.imageMessage?.contextInfo
    ?? content?.videoMessage?.contextInfo ?? content?.documentMessage?.contextInfo;
  const quotedContent = normalizeMessageContent(context?.quotedMessage);
  const quoted = mediaOf(quotedContent);
  if (!quoted || !context?.stanzaId) return undefined;
  return {
    ...quoted,
    message: {
      key: { remoteJid: message.key.remoteJid, id: context.stanzaId, participant: context.participant ?? undefined },
      message: quotedContent,
    },
  };
}

/** Enlace de TikTok/Instagram/YouTube en el texto del mensaje o, si no hay, en el mensaje citado. */
export function findMessageLink(message: WAMessage): FoundLink | undefined {
  const content = normalizeMessageContent(message.message);
  const own = findLink(messageText(content));
  if (own) return own;
  const context = content?.extendedTextMessage?.contextInfo ?? content?.imageMessage?.contextInfo
    ?? content?.videoMessage?.contextInfo ?? content?.documentMessage?.contextInfo;
  return findLink(messageText(normalizeMessageContent(context?.quotedMessage)));
}
