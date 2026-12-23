<p align="center">
  <img src="docs/banner.svg" alt="Figuras con sonido: bot de WhatsApp que convierte videos en figuras animadas con audio" width="100%">
</p>

<h1 align="center">Figuras con sonido para WhatsApp 🔊</h1>

<p align="center">
  <b>Bot de WhatsApp que convierte cualquier video en una figura animada con sonido.</b><br>
  Hasta desde un <b>enlace de YouTube, TikTok o Instagram</b>, empezando en el <b>segundo exacto</b> que quieras.<br>
  <i>WhatsApp sound sticker bot: turn any video (or YouTube/TikTok/Instagram link) into an animated sticker with audio. <a href="#resumen">Resumen rápido abajo</a>.</i>
</p>

<p align="center">
  <a href="https://github.com/coelhobugado/whatsapp-figurinhas-com-som/actions/workflows/test.yml"><img src="https://github.com/coelhobugado/whatsapp-figurinhas-com-som/actions/workflows/test.yml/badge.svg" alt="pruebas"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-green" alt="Licencia MIT"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A522.12-339933?logo=node.js&logoColor=white" alt="Node.js 22.12+">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/FFmpeg-007808?logo=ffmpeg&logoColor=white" alt="FFmpeg">
</p>

---

<p align="center">
  <img src="docs/exemplo-lhama.webp" alt="Figura animada de una llama, generada por el bot a partir del corto Caminandes" width="256"><br>
  <sub>Figura de verdad, generada por el bot en 3,6 s con <code>!som 1:10-1:14</code>. 🔊 <a href="https://github.com/coelhobugado/whatsapp-figurinhas-com-som/raw/main/docs/exemplo-lhama.mp4"><b>Descarga el video con sonido</b></a> (165 KB; GitHub no reproduce sonido en imágenes).<br>
  Escena del corto <a href="https://studio.blender.org/projects/caminandes/">Caminandes: Llama Drama</a> © Blender Foundation, <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>.</sub>
</p>

## Qué es

Manda un video, o solo su enlace, con `!som`, y recibe de vuelta una **figura animada que reproduce el audio**:

```
tú:   !som 0:42 https://youtube.com/watch?v=…
bot:  ⏳ … 🔊  [figura animada del fragmento 0:42–0:52, con sonido]
```

El bot corre en tu computadora o servidor, conectado a un número de WhatsApp como un "dispositivo vinculado". Cualquier persona (o solo quien tú habilites) manda el video o el enlace a ese número y recibe la figura con audio de vuelta, en privado o en grupos.

> **¿Y WhatsApp oficial?** En noviembre de 2026 WhatsApp empezó a habilitar, poco a poco y para pocas personas, la creación de figuras con sonido a partir de un video de la galería. El bot funciona para **todo el mundo, ya**, y hace lo que la app no hace: figura directo desde un **enlace** (sin descargar el video), elección del **fragmento exacto** de videos largos y uso **en grupo**, sin que nadie salga de la conversación.

## Funciones

- 🔊 **Figura con sonido**: a partir de video de celular, GIF o video enviado como documento.
- 🔗 **Directo desde el enlace**: YouTube, TikTok o Instagram, sin descargar nada en el celular.
- ⏱️ **Fragmento exacto**: `!som 0:42` o `!som 0:42-0:47`, incluso de videos de horas (solo se descarga el pedazo). Enlace de YouTube con tiempo (`?t=42`) ya empieza en el punto correcto.
- 🖱️ **Instalación de 1 clic** en Windows: instala lo que falte y abre el QR en el navegador.
- ⚡ **Rápido**: ~3–8 s por figura, incluso con video 1080p pesado ([mira cómo](#cómo-quedó-rápido)).
- 🖼️ **Sin bordes negros**: llena el cuadrado 512×512 recortando el centro, o `entero` para mantener la imagen completa con fondo transparente.
- 🏷️ **Nombre del paquete personalizado** ("Creada por …") grabado en la figura.
- 🛟 **Nunca deja a nadie sin respuesta**: si el sonido falla, manda la versión sin sonido y explica el motivo (video sin audio, audio en silencio, rechazo de WhatsApp…).
- 🧵 **Cola justa**: un pedido por persona a la vez, posición en la cola y límite de tiempo por pedido.
- 🔒 **Privado**: la conversión es local, con FFmpeg, y los videos no pasan por servicios de conversión. Los enlaces se descargan de la propia plataforma (en TikTok, una de las fuentes de respaldo usa el sitio SSSTik).
- 🙂 También hace figuras normales (sin sonido) de foto, video y GIF.

## Comandos

| Comando | Qué hace |
|---|---|
| `!som` (o `!fs`) | Figura animada **con sonido**. Manda el video con esa leyenda o responde a un video con `!som`. |
| `!som <enlace>` | Lo mismo, a partir de un enlace de **YouTube, TikTok o Instagram**. |
| `!som 0:42 <enlace>` | Empieza en el **0:42** y usa hasta 10 s. `!som 0:42-0:47` usa solo ese pedazo. También sirve con video enviado. |
| `!fig` (o `!f`, `!s`) | Figura normal, sin sonido, de foto, video, GIF o enlace (acepta el fragmento también). |
| `!ayuda` (o `!ajuda`) | Lista los comandos. |

- Formatos de tiempo aceptados: `42`, `42s`, `0:42`, `1:02:03`. En YouTube, el enlace de "Compartir › Empezar en" (`?t=42`) ya define el inicio.
- También puedes **responder** a un mensaje que tenga el enlace o el video con el comando.
- `!som entero` / `!fig entero`: mantiene la imagen completa (bordes transparentes) en vez de recortar.
- Reacciones del bot: ⏳ procesando · 🔊 salió con sonido · ✅ salió sin sonido · ❌ error.
- Límites: hasta **10 segundos** por figura; video enviado de hasta **16 MB** (por enlace, videos más grandes funcionan: solo se descarga el fragmento).

## Instalación

### Forma fácil (1 clic)

**Windows**

1. En esta página, haz clic en **Code › Download ZIP** y extrae la carpeta.
2. Haz doble clic en **`INICIAR-WINDOWS.bat`**.
   - Si Windows avisa "Windows protegió tu PC", haz clic en **Más información › Ejecutar de todas formas**.
3. Instala solo lo que falte (Node.js y FFmpeg, con `winget`), pregunta el nombre que aparecerá en las figuras y enciende el bot.
4. El navegador se abre con un **código QR**. En el celular del bot: **WhatsApp › Configuración › Dispositivos vinculados › Vincular un dispositivo** y escanéalo.

Las próximas veces, solo haz doble clic en el mismo archivo. Para apagar, cierra la ventana negra.

**macOS / Linux**

Descarga el ZIP (o `git clone`), abre la terminal en la carpeta y ejecuta:

```bash
bash iniciar-mac-linux.sh
```

Comprueba Node.js y FFmpeg (los instala con Homebrew o `apt` cuando puede), instala las dependencias, crea el `.env` y enciende el bot.

### Forma manual (para desarrolladores)

**Requisitos**

- [Node.js](https://nodejs.org) 22.12 o más nuevo
- [FFmpeg](https://ffmpeg.org) y ffprobe en el PATH, con `libwebp`, `libopus` y `libx264` (el bot lo comprueba al iniciar):
  - **Windows**: `winget install Gyan.FFmpeg` (o el build "full" de [gyan.dev](https://www.gyan.dev/ffmpeg/builds/))
  - **Linux**: `sudo apt install ffmpeg`
  - **macOS**: `brew install ffmpeg`
- Un número de WhatsApp para el bot (de preferencia separado del tuyo).

**Ejecución**

```bash
git clone https://github.com/coelhobugado/whatsapp-figurinhas-com-som.git
cd whatsapp-figurinhas-com-som
npm install
cp .env.example .env      # en Windows: copy .env.example .env
npm start
```

La primera vez aparece un **QR** en la terminal y también como imagen en **http://localhost:3999**. En el celular del bot: **Configuración › Dispositivos vinculados › Vincular un dispositivo** y escanéalo. La sesión queda guardada en `sessao/`; las próximas veces el bot conecta solo.

Listo: manda un video con la leyenda `!som` al número del bot.

**En Termux (celular Android):** si `npm start` falla por `tsx`/`esbuild`, compila y ejecuta la versión JavaScript:

```bash
npm run build
npm run start:dist
```

Para vincular desde el mismo celular sin escanear el QR, llena `PAIRING_NUMBER` en el `.env` con el número del bot (solo dígitos, con código de país) y ejecuta de nuevo; aparecerá un código de 8 dígitos para ingresar en WhatsApp › Configuración › Dispositivos vinculados › Vincular con número de teléfono.

## Configuración (`.env`)

| Variable | Por defecto | Para qué |
|---|---|---|
| `ALLOWED_NUMBERS` | vacío (todos) | Números que pueden usar el bot (solo dígitos, con código de país y área, separados por coma). Ej.: `5511999998888`. Un número brasileño sin el 55, o con/sin el 9 delante, también se reconoce. |
| `STICKER_PACK_NAME` | `Creada por Dexter` | Nombre que se muestra al tocar la figura. |
| `STICKER_PUBLISHER` | vacío | Autor mostrado al lado del nombre. |
| `AUTH_DIR` | `./sessao` | Dónde se guarda la sesión de WhatsApp. |
| `QR_PORT` | `3999` | Puerto de la página local del QR. |
| `PAIRING_NUMBER` | vacío | Número de WhatsApp del bot (solo dígitos, con código de país). Si se llena, vincula por código de 8 dígitos en vez de QR — útil en Termux, en el mismo celular. |
| `MAX_PENDING` | `5` | Cuántos pedidos pueden esperar en la cola. |
| `FFMPEG_PATH`, `FFPROBE_PATH` | PATH | Ruta de FFmpeg, si no está en el PATH. |
| `YTDLP_PATH` | PATH | `yt-dlp` opcional, usado como respaldo si las bibliotecas JS fallan. |
| `DEBUG` | `false` | Muestra cada mensaje recibido y el tiempo de cada etapa (sin contenido ni números). |
| `LOG_LEVEL` | `silent` | Logs internos de Baileys. |

## Cómo funciona

```mermaid
flowchart LR
  A[Video + !som] --> B[Descarga el medio]
  B --> C[Decodifica 1x<br/>512 px · 15 qps]
  B --> D[Extrae el audio<br/>Ogg/Opus]
  C --> E[Estima el tamaño<br/>con muestras]
  E --> F[Codifica el WebP<br/>≤ 500 KB]
  F --> G[Sube la figura]
  D --> H[Sube el audio<br/>+ sidecar]
  G --> I[Mensaje de<br/>figura con sonido]
  H --> I
```

### Cómo quedó rápido

Lo que más pesa es codificar el WebP animado (2–5 s por intento en un video pesado), y un video de celular rara vez cabe en 500 KB con la primera calidad. En vez de probar calidad por calidad, el bot:

1. **Decodifica el video una sola vez** a un intermediario de 512 px a 15 cuadros/s (solo los primeros 10 s), mientras extrae el audio en paralelo.
2. **Estima el tamaño** de cada escalón de calidad con muestras de ~1,5 s (inicio, medio y fin), en dos rondas de muestras paralelas.
3. **Codifica una vez**, directo en el mejor escalón que debería caber. Si la estimación falla, baja un escalón.

| Video de prueba | Ingenuo (intento por intento) | Este bot |
|---|---|---|
| 1080×1920, 12 s, mucho movimiento | ~22 s | **~7 s** |
| 720×1280, 4 s | — | **~3,5 s** |

Mídelo en tu computadora con `npm run bench -- tu-video.mp4`.

El audio sale en **Ogg/Opus mono 48 kHz**, el formato de los mensajes de voz, que suena en todos los dispositivos. Lleva un fade de 20 ms al inicio y 120 ms al final para no chasquear cuando la figura se repite. El audio totalmente en silencio se detecta.

### La figura con sonido en el protocolo

La figura y el audio se suben como medios separados. El audio recibe un `streamingSidecar` (HMAC-SHA256 de cada bloque de 64 KiB del archivo cifrado, truncado a 10 bytes). El mensaje va así:

```
Message
 └─ 134 FutureProofMessage
      └─ 1 Message
           └─ 26 StickerMessage (WebP animado)
                └─ 26 AudioMessage (Ogg/Opus + streamingSidecar)
```

El campo 134 y `StickerMessage.26` no existen en el protobuf de [Baileys](https://github.com/WhiskeySockets/Baileys). El bot reemplaza `proto.Message.encode` por una versión que arma esos bytes solo en los mensajes marcados; todos los demás mensajes salen idénticos (hay una prueba para eso). Detalles en [`src/sound-sticker.ts`](src/sound-sticker.ts).

## Estructura

| Archivo | Papel |
|---|---|
| [`src/bot.ts`](src/bot.ts) | Conexión, comandos, cola, mensajes de error |
| [`src/convert.ts`](src/convert.ts) | Video → WebP animado + audio, con la estimación de tamaño |
| [`src/sound-sticker.ts`](src/sound-sticker.ts) | Arma y envía la figura con sonido |
| [`src/webp.ts`](src/webp.ts) | Lee el WebP y graba el nombre del paquete (EXIF) |
| [`src/link-download.ts`](src/link-download.ts) | Descarga videos de TikTok/Instagram/YouTube por el enlace, con fuentes de respaldo |
| [`src/commands.ts`](src/commands.ts) | Comandos y localización del medio (incluso citado) |
| [`src/queue.ts`](src/queue.ts) | Cola con límite por persona y tiempo máximo |
| [`src/qr-page.ts`](src/qr-page.ts) | Página local con el QR de vinculación |

```bash
npm run converter -- video.mp4 [--entero] [--inicio 0:42-0:47]   # genera salida/video.webp y salida/video.ogg, sin WhatsApp
npm run bench -- video.mp4                   # mide el tiempo de cada etapa
npm run check                                # tipos + pruebas (las pruebas usan FFmpeg)
```

## Preguntas frecuentes

**¿Cómo hacer una figura con sonido en WhatsApp?**
Ejecuta este bot, manda un video (o un enlace de YouTube, TikTok o Instagram) al número del bot con `!som` y usa la figura que regrese: puedes reenviarla a otras conversaciones.

**¿WhatsApp ya no hace esto solo?**
Está empezando: desde noviembre de 2026 WhatsApp habilita poco a poco, para algunas personas, la creación de figuras con sonido a partir de un video de la galería. El bot funciona para todo el mundo ahora y hace lo que la app no hace: figura directo desde un enlace, elección del fragmento exacto de videos largos y uso en grupo.

**¿Cómo hago una figura de un momento específico de un video de YouTube?**
Manda `!som 1:23 <enlace>` (empieza en 1:23 y usa hasta 10 s) o `!som 1:23-1:28 <enlace>` (solo ese pedazo). O, en YouTube, usa **Compartir › Empezar en** y manda el enlace con `!som`. Solo se descarga el fragmento, así que funciona incluso con videos de horas.

**¿Funciona en grupo?**
Sí. Cualquier participante puede mandar `!som` con un video o respondiendo a un video del grupo (respetando `ALLOWED_NUMBERS`, si está configurado).

**¿Por qué la figura llegó sin sonido?**
El bot responde con el motivo: el video no tenía audio, el audio estaba en silencio, o WhatsApp rechazó la versión con sonido. En ese caso manda la versión sin sonido para que no te quedes sin nada.

**¿Puedo usar mi número personal?**
Puedes, pero es más seguro usar un número separado. Si usas el tuyo, los comandos que escribas en cualquier conversación también serán atendidos.

**¿Hay que dejar la computadora encendida?**
Sí, el bot tiene que estar corriendo para responder. Para estar disponible 24 h, ejecútalo en un servidor o VPS (Node.js + FFmpeg) o en un celular Android con Termux.

## Solución de problemas

| Síntoma | Qué hacer |
|---|---|
| "El FFmpeg instalado no tiene el encoder…" | Instala un build completo de FFmpeg (mira Requisitos). |
| El QR no aparece | Abre http://localhost:3999 en el navegador. |
| `INICIAR-WINDOWS.bat` dice que no encontró FFmpeg justo después de instalarlo | Cierra la ventana y abre el archivo de nuevo (Windows solo ve programas nuevos en una ventana nueva). |
| "No entendí el tiempo…" | Usa `!som 0:42` o `!som 0:42-0:47` (minutos:segundos). |
| El bot no responde | Ejecuta con `DEBUG=true` y mira si llegan los mensajes; revisa `ALLOWED_NUMBERS`. |
| "Otra copia del bot abrió esta misma sesión" | Solo puede haber un bot corriendo por sesión. Cierra el otro. |
| "El celular desconectó el bot" | Borra la carpeta `sessao/` y escanea el QR de nuevo. |

## Avisos

- **Formato no oficial.** La estructura de la figura con sonido viene de ingeniería inversa de la aplicación; una actualización de WhatsApp puede hacer que llegue sin sonido. El bot entonces manda la versión sin sonido.
- **Cliente no oficial.** [Baileys](https://github.com/WhiskeySockets/Baileys) conecta como "dispositivo vinculado". La automatización en WhatsApp puede llevar al bloqueo del número, principalmente con muchos mensajes o respuestas a desconocidos. Úsalo con moderación y bajo tu propio riesgo. Este proyecto no tiene relación con WhatsApp ni con Meta.
- La carpeta `sessao/` equivale a estar conectado a la cuenta. Está en `.gitignore`: **nunca la publiques**.

---

<a id="resumen"></a>

## Resumen rápido

**Bot de figuras con sonido para WhatsApp.** Manda un video con la leyenda `!som` y recibe una **figura animada que reproduce el audio del video**. Hecho con Node.js, TypeScript, [Baileys](https://github.com/WhiskeySockets/Baileys) y FFmpeg.

- Convierte videos de celular, GIF, videos enviados como documento y **enlaces de YouTube/TikTok/Instagram** en **figuras con sonido** de WhatsApp.
- Elige el momento exacto: `!som 0:42 <enlace>` o `!som 0:42-0:47 <enlace>`; solo se descarga ese fragmento, así que funciona con videos de horas. Los enlaces de YouTube con `?t=` empiezan en ese tiempo.
- Instalación de 1 clic en Windows (`INICIAR-WINDOWS.bat` instala Node.js y FFmpeg con winget y abre el QR en el navegador); `iniciar-mac-linux.sh` para macOS/Linux.
- Rápido: ~3–8 s por figura. El video se decodifica una vez, el nivel de calidad del WebP se elige por muestreo y el audio se extrae en paralelo.
- Llena el cuadrado 512×512 (recorte centrado) o mantiene el cuadro completo con bordes transparentes (`!som entero`).
- Nombre de paquete personalizado, cola justa por usuario, mensajes de error amigables, detección de audio en silencio y respaldo automático a una figura normal.
- La conversión corre localmente; sin servicios de conversión de terceros. Los enlaces se obtienen de las propias plataformas (un respaldo de TikTok usa SSSTik).

**Inicio rápido:** instala Node.js 22.12+ y FFmpeg (con libwebp, libopus, libx264) y luego:

```bash
npm install && cp .env.example .env && npm start
```

Escanea el QR (en la terminal o http://localhost:3999) desde **Configuración › Dispositivos vinculados** en el celular del bot. Comandos: `!som` (figura con sonido), `!fig` (figura normal), `!ayuda` (ayuda).

**Cómo se envía la figura con sonido:** el WebP y un audio Ogg/Opus estilo nota de voz se suben por separado. El audio recibe un `streamingSidecar` y el mensaje se envuelve como `Message.134 (FutureProofMessage) › Message.26 (StickerMessage) › StickerMessage.26 (AudioMessage)`. Estos campos no están en el protobuf de Baileys, así que el bot parchea `proto.Message.encode` solo para los mensajes marcados. El formato se obtuvo por ingeniería inversa y puede romperse con actualizaciones de WhatsApp; este proyecto no está afiliado con WhatsApp ni con Meta. Úsalo bajo tu propio riesgo.

## Licencia

[MIT](LICENSE) © 2026 Gabriel Fonseca Silva

Los archivos de ejemplo `docs/exemplo-lhama.webp` y `docs/exemplo-lhama.mp4` son un fragmento de 4 s del corto [Caminandes: Llama Drama](https://studio.blender.org/projects/caminandes/) (Pablo Vazquez, Beorn Leonard y Francesco Siddi; música y sonido de Jan Morgenstern), © Blender Foundation, bajo [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Siguen bajo esa licencia, no bajo la MIT.
