/**
 * Envío de figura con sonido.
 *
 * WhatsApp representa la figura sonora como un StickerMessage que lleva un
 * AudioMessage en el campo 26, envuelto en un FutureProofMessage en el campo 134 de Message:
 *
 *   Message
 *    └─ 134 FutureProofMessage
 *         └─ 1 Message
 *              └─ 26 StickerMessage (WebP animado)
 *                   └─ 26 AudioMessage (Ogg/Opus + streamingSidecar)
 *
 * Estos dos campos no existen en el protobuf de Baileys 7.0.0-rc14, así que los bytes se
 * arman aquí y se anexan con un encoder adaptado. El formato viene de ingeniería
 * inversa de la aplicación y puede cambiar en futuras versiones de WhatsApp.
 */
import { createCipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  generateWAMessageFromContent, getMediaKeys, prepareWAMessageMedia, proto,
  type WAMessage, type WASocket,
} from '@whiskeysockets/baileys';

const FIELD_STICKER = 26;          // Message.stickerMessage
const FIELD_STICKER_AUDIO = 26;    // StickerMessage.<audio>, ausente en el proto de Baileys
const FIELD_SOUND_WRAPPER = 134;   // Message.<FutureProofMessage de la figura sonora>, ausente en el proto de Baileys
const FIELD_FUTURE_PROOF_MESSAGE = 1;
const SIDECAR_CHUNK = 64 * 1024;

/**
 * Marca el objeto Message que debe salir en formato sonoro. Es un Symbol enumerable para
 * sobrevivir a los `{ ...message }` que Baileys hace en algunos caminos (grupos, reenvío).
 * protobufjs ignora las claves Symbol, así que la marca no se filtra a otros mensajes.
 */
export const SOUND_STICKER_BYTES = Symbol.for('bot-figurinha-som.wrapper');
type MarkedMessage = proto.IMessage & { [SOUND_STICKER_BYTES]?: Uint8Array };

function varint(value: number): Buffer {
  const bytes: number[] = [];
  do {
    let byte = value % 128;
    value = Math.floor(value / 128);
    if (value) byte |= 0x80;
    bytes.push(byte);
  } while (value);
  return Buffer.from(bytes);
}

/** Campo protobuf de tipo "length-delimited" (wire type 2). */
function lengthField(field: number, payload: Uint8Array): Buffer {
  return Buffer.concat([varint(field * 8 + 2), varint(payload.length), payload]);
}

/** Bytes del FutureProofMessage que va en el campo 134. */
export function buildSoundStickerWrapper(sticker: proto.Message.IStickerMessage, audio: proto.Message.IAudioMessage): Buffer {
  const stickerBytes = Buffer.concat([
    proto.Message.StickerMessage.encode(sticker).finish(),
    lengthField(FIELD_STICKER_AUDIO, proto.Message.AudioMessage.encode(audio).finish()),
  ]);
  const innerMessage = lengthField(FIELD_STICKER, stickerBytes);
  return lengthField(FIELD_FUTURE_PROOF_MESSAGE, innerMessage);
}

let encoderInstalled = false;
/**
 * Reemplaza `proto.Message.encode` por una versión que, para mensajes marcados, envía el
 * sobre 134 en lugar del campo 26. Los demás mensajes pasan directo por el original.
 * Baileys llama esta función también al copiar el mensaje a tus otros dispositivos
 * (deviceSentMessage), así que la copia sale en el mismo formato.
 */
export function installSoundStickerEncoder(): void {
  if (encoderInstalled) return;
  const original = proto.Message.encode;
  const patched = function encode(message: MarkedMessage, writer?: Parameters<typeof original>[1]) {
    const wrapper = message?.[SOUND_STICKER_BYTES];
    if (!wrapper) return original.call(proto.Message, message, writer);
    // `stickerMessage` queda en el objeto solo para que Baileys marque mediatype="sticker" en la stanza.
    const { stickerMessage: _visibleOnlyToBaileys, ...rest } = message;
    const out = original.call(proto.Message, rest, writer);
    out.uint32(FIELD_SOUND_WRAPPER * 8 + 2).bytes(wrapper);
    return out;
  };
  proto.Message.encode = patched as typeof original;
  encoderInstalled = true;
}

/**
 * streamingSidecar del audio: un HMAC-SHA256 truncado a 10 bytes para cada bloque de 64 KiB
 * del archivo cifrado, encadenado con los 16 bytes anteriores (el IV, en el primer bloque).
 * Rehace el cifrado con la misma mediaKey de la subida y comprueba el hash antes de confiar en el resultado.
 */
export async function createStreamingSidecar(audio: Buffer, mediaKey: Uint8Array, fileEncSha256: Uint8Array): Promise<Buffer> {
  const { iv, cipherKey, macKey } = await getMediaKeys(Buffer.from(mediaKey), 'audio');
  if (!iv || !cipherKey || !macKey) throw new Error('No pude derivar las claves del audio.');
  const cipher = createCipheriv('aes-256-cbc', cipherKey, iv);
  const encrypted = Buffer.concat([cipher.update(audio), cipher.final()]);
  const mac = createHmac('sha256', macKey).update(iv).update(encrypted).digest().subarray(0, 10);
  const hash = createHash('sha256').update(encrypted).update(mac).digest();
  if (hash.length !== fileEncSha256.length || !timingSafeEqual(hash, Buffer.from(fileEncSha256)))
    throw new Error('El audio cifrado no coincide con lo enviado al servidor.');
  const parts: Buffer[] = [];
  for (let start = 0; start < encrypted.length; start += SIDECAR_CHUNK) {
    const previous = start === 0 ? iv : encrypted.subarray(start - 16, start);
    const chunk = encrypted.subarray(start, start + SIDECAR_CHUNK);
    parts.push(createHmac('sha256', macKey).update(previous).update(chunk).digest().subarray(0, 10));
  }
  return Buffer.concat(parts);
}

export type SoundStickerInput = {
  sticker: Buffer;      // WebP animado 512×512
  audio: Buffer;        // Ogg/Opus
  durationMs: number;
  quoted?: WAMessage;
};

/** Sube los dos medios, arma el mensaje sonoro y lo envía. Devuelve el id del mensaje. */
export async function sendSoundSticker(socket: WASocket, jid: string, input: SoundStickerInput): Promise<string> {
  if (!socket.user?.id) throw new Error('Socket todavía sin autenticar.');
  const options = { upload: socket.waUploadToServer, mediaUploadTimeoutMs: 60_000 };
  const visual = await prepareWAMessageMedia({ sticker: input.sticker, isAnimated: true, width: 512, height: 512 }, options);
  const sound = await prepareWAMessageMedia({
    audio: input.audio, mimetype: 'audio/ogg; codecs=opus', seconds: Math.max(1, Math.ceil(input.durationMs / 1000)),
  }, options);
  const audioMessage = sound.audioMessage;
  if (!visual.stickerMessage || !audioMessage?.mediaKey || !audioMessage.fileEncSha256)
    throw new Error('Falló la preparación de los medios de la figura.');
  audioMessage.streamingSidecar = await createStreamingSidecar(input.audio, audioMessage.mediaKey, audioMessage.fileEncSha256);

  const message = generateWAMessageFromContent(jid, visual, { userJid: socket.user.id, quoted: input.quoted });
  const content = message.message as MarkedMessage | null | undefined;
  if (!content?.stickerMessage || !message.key.id) throw new Error('Falló el armado del mensaje.');
  content.stickerMessage.isAnimated = true;
  content[SOUND_STICKER_BYTES] = buildSoundStickerWrapper(content.stickerMessage, audioMessage);

  installSoundStickerEncoder();
  await socket.relayMessage(jid, content, { messageId: message.key.id });
  return message.key.id;
}
