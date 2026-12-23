# AGENTS.md — guía para asistentes de IA

> Este archivo es para **ti, IA** (Claude, ChatGPT, Copilot, Cursor, etc.).
> El `README.md` es para humanos. Aquí está lo que necesitas saber para **tocar el proyecto**
> y para **explicarle a tu usuario** cómo instalar, usar y modificar el bot, en lenguaje sencillo.

---

## 1. El proyecto en una frase

Bot de WhatsApp (Node.js + TypeScript + Baileys + FFmpeg) que recibe un video con la leyenda `!som`
y devuelve una **figura animada que reproduce el audio del video**. También hace figuras normales (`!fig`).
Ambos aceptan un enlace de TikTok/Instagram/YouTube en lugar del video (`!som <enlace>`, `!fig <enlace>`).

Corre en la computadora del usuario o en un servidor, conectado a un número de WhatsApp como "dispositivo vinculado" (por QR o por código de vinculación).

## 2. Cómo hablarle al usuario

El usuario típico **no es programador**. Quiere el bot funcionando y quizás cambiar el nombre de la figura.

- Habla en **español**, frases cortas, sin jerga. Di "terminal", no "shell"; "carpeta", no "directorio".
- Da **un paso a la vez** y pídele que confirme lo que apareció en pantalla antes del siguiente.
- Muestra comandos en bloques de código listos para copiar. Di **dónde** escribirlos (terminal, dentro de la carpeta del proyecto).
- Pregunta el **sistema operativo** (Windows, macOS, Linux) antes de dar comandos de instalación.
- Cuando algo falle, pide el **mensaje exacto** de la terminal (sin números de teléfono) y usa la tabla de la sección 7.
- Avisa de los riesgos una vez, sin sermón: es un cliente **no oficial** de WhatsApp; el número puede ser bloqueado si se abusa. Recomienda un **número separado**.

### Explicación lista (adáptala)

> "Este programa corre en tu computadora (o servidor) y se conecta a un número de WhatsApp, como WhatsApp Web.
> Cuando alguien manda un video a ese número con la palabra `!som`, lo convierte en una figura
> que reproduce el sonido y lo devuelve. Para funcionar, el dispositivo donde corre tiene que estar encendido con el programa abierto."

## 3. Guion de instalación para guiar al usuario

**Camino más fácil (recomiéndalo primero):**

- **Windows:** descargar el ZIP de GitHub (**Code › Download ZIP**), extraer y hacer doble clic en `INICIAR-WINDOWS.bat`.
  Instala Node.js y FFmpeg con `winget` si faltan, ejecuta `npm ci`, crea el `.env` (preguntando el nombre de las figuras)
  y enciende el bot abriendo el QR en el navegador. Si Windows muestra "Windows protegió tu PC":
  **Más información › Ejecutar de todas formas**. Si dice que no encontró FFmpeg justo después de instalarlo: cerrar y abrir de nuevo.
- **macOS/Linux:** `bash iniciar-mac-linux.sh` en la carpeta del proyecto (usa Homebrew/apt cuando puede).
- Los dos aceptan un modo de prueba que prepara todo sin encender el bot: `scripts/iniciar.ps1 -SoPreparar` / `bash iniciar-mac-linux.sh --so-preparar`.

**Camino manual (si el fácil falla):**

1. **Instalar Node.js 22.12 o más nuevo** — https://nodejs.org (versión LTS). Comprobar: `node -v`.
2. **Instalar FFmpeg** (necesita tener `libwebp`, `libopus`, `libx264`; el bot lo comprueba al iniciar):
   - Windows: `winget install Gyan.FFmpeg` (después **cerrar y abrir la terminal** de nuevo)
   - macOS: `brew install ffmpeg`
   - Linux: `sudo apt install ffmpeg`
   - Comprobar: `ffmpeg -version`
3. **Entrar a la carpeta del proyecto** en la terminal (`cd ruta/whatsapp-figurinhas-com-som`).
4. `npm install`
5. Crear el archivo de configuración: `cp .env.example .env` (Windows: `copy .env.example .env`).
6. `npm start`
7. Aparecerá un **código QR** en la terminal (o se abrirá http://localhost:3999). En el celular del número del bot:
   **Configuración › Dispositivos vinculados › Vincular un dispositivo** y escanear.
   Si usaste `PAIRING_NUMBER` en el `.env`, en su lugar aparece un **código de 8 dígitos** que se ingresa en
   **Configuración › Dispositivos vinculados › Vincular con número de teléfono**.
8. Apareció `Bot conectado.` → listo. Probar mandando un video con la leyenda `!som` al número del bot.

Para apagar: `Ctrl + C` en la terminal. Las próximas veces basta `npm start` (la sesión queda guardada en `sessao/`).

## 4. Comandos del bot (lo que escribe el usuario final en WhatsApp)

| Comando | Alias | Hace |
|---|---|---|
| `!som` | `!fs`, `!figsom` | Figura animada **con sonido** (video, GIF, video como documento o enlace) |
| `!fig` | `!figurinha`, `!f`, `!s` | Figura normal, sin sonido (foto, video, GIF o enlace) |
| `!ayuda` | `!help`, `!comandos`, `!ajuda` | Lista los comandos |

- Funciona mandando el medio **con la leyenda** o **respondiendo** a un medio/enlace con el comando.
- `entero` después del comando (`!som entero`) mantiene la imagen completa con bordes transparentes; por defecto se recorta el centro.
- **Fragmento:** `!som 0:42 <enlace>` empieza en 0:42 y usa hasta 10 s; `!som 0:42-0:47` usa solo ese pedazo. Sirve para enlace y para video
  enviado. Formatos: `42`, `42s`, `0:42`, `1:02:03`. Enlace de YouTube con `?t=42` ya empieza ahí. Por enlace, solo se descarga el fragmento
  cuando el video es grande (funciona con videos de horas). Código: `parseClip` en `src/commands.ts`, `startSeconds`/`maxSeconds`
  en `src/convert.ts`, `fetchClip` en `src/link-download.ts`.
- Límites: hasta **10 s** por figura; video enviado de hasta **16 MB**.
- Reacciones del bot: ⏳ procesando · 🔊 salió con sonido · ✅ salió sin sonido · ❌ error.

## 5. Configuración (`.env`) — cambios que el usuario más pide

| Pedido del usuario | Qué cambiar en `.env` |
|---|---|
| "Quiero cambiar el nombre que aparece en la figura" | `STICKER_PACK_NAME=Mi Nombre` (y opcional `STICKER_PUBLISHER=`) |
| "Solo yo / solo mis amigos pueden usarlo" | `ALLOWED_NUMBERS=5511999998888,5521988887777` (solo dígitos, con 55 + DDD; un número brasileño sin el 55 o con/sin el 9 también se reconoce, vía `phoneVariants` en `src/commands.ts`). Con `DEBUG=true`, el log muestra por qué se rechazó a alguien |
| "El puerto 3999 está ocupado" | `QR_PORT=4000` |
| "No encuentra FFmpeg" | `FFMPEG_PATH=` y `FFPROBE_PATH=` con la ruta completa del ejecutable |
| "Quiero ver qué está pasando" | `DEBUG=true` |
| "La cola se llena rápido" | `MAX_PENDING=10` |
| "Vincular sin QR (mismo celular / Termux)" | `PAIRING_NUMBER=584121234567` (solo dígitos, con código de país) |

Después de cambiar el `.env`, hay que **parar (`Ctrl + C`) y ejecutar `npm start` de nuevo**.
Vacío en `ALLOWED_NUMBERS` = **cualquier persona** puede usarlo. El propio número del bot siempre puede.

## 6. Mapa del código (para cuando haya que modificar)

| Archivo | Responsabilidad |
|---|---|
| `src/bot.ts` | Punto de entrada. Lee `.env`, conecta con WhatsApp, recibe mensajes, cola, mensajes de error amigables, reconexión |
| `src/commands.ts` | Lista de comandos/alias (`ALIASES`), texto de `!ayuda` (`HELP_TEXT`), encontrar medio/enlace en el mensaje o en el citado |
| `src/convert.ts` | Video → WebP animado 512×512 (≤ 500 KB) + audio Ogg/Opus. Escalera de calidad `LADDER` y estimación por muestras |
| `src/ffmpeg.ts` | Ejecuta FFmpeg/ffprobe sin shell, `checkTools()`, `ConversionError` (mensaje para el usuario) vs `ToolError` (solo log) |
| `src/sound-sticker.ts` | Arma y envía la figura con sonido (campos de protobuf no oficiales, parche en `proto.Message.encode`) |
| `src/webp.ts` | Lee WebP y graba el nombre del paquete (EXIF) |
| `src/link-download.ts` | Obtiene el video de enlaces de TikTok/Instagram/YouTube para `!som`/`!fig`, con fuentes de respaldo (+ `yt-dlp` opcional). Bibliotecas que hablan con la plataforma (excepción: la fuente de respaldo `tiktok-api-dl v2` usa el sitio SSSTik) y FFmpeg limitado a HTTPS. Busca solo el fragmento pedido (`fetchClip`) cuando el video es grande |
| `src/queue.ts` | Cola: un pedido por vez, uno por persona, límite total, timeout de 3 min |
| `src/qr-page.ts` | Página local con el QR |
| `src/cli.ts` | `npm run converter -- video.mp4 [--inicio 0:42-0:47]` — prueba la conversión sin WhatsApp, graba en `salida/` |
| `INICIAR-WINDOWS.bat` + `scripts/iniciar.ps1` | Instalador/iniciador de 1 clic en Windows (winget, npm ci, .env, abre el QR) |
| `iniciar-mac-linux.sh` | Lo mismo para macOS/Linux |
| `scripts/bench.ts` | `npm run bench -- video.mp4` — mide el tiempo de cada etapa |
| `test/*.test.ts` | Pruebas (`node --test`), usan FFmpeg de verdad |

### Recetas comunes

- **Nuevo alias de comando**: agregar en `ALIASES` en `src/commands.ts` y, si tiene sentido, en `HELP_TEXT`.
- **Nuevo comando**: agregar al tipo `Command` y a `ALIASES` (`src/commands.ts`), tratar en `handle()` en `src/bot.ts`, actualizar `HELP_TEXT`, el `README.md` y una prueba en `test/commands.test.ts`.
- **Cambiar un texto que responde el bot**: los mensajes están en `src/bot.ts` (`friendlyError`, `trySoundSticker`, `handle`, `onMessage`) y `HELP_TEXT` en `src/commands.ts`.
- **Cambiar límites de figura** (10 s, 16 MB, 500 KB): constantes al inicio de `src/convert.ts`. Los límites 512 px / 500 KB / 100 KB vienen de WhatsApp — **no los aumentes**, la figura pasa a ser rechazada.
- **Probar la conversión sin WhatsApp**: `npm run converter -- video.mp4 [--entero]`.

## 7. Problemas comunes → qué decirle al usuario

| Mensaje / síntoma | Causa | Solución para darle al usuario |
|---|---|---|
| `El FFmpeg instalado no tiene el encoder "..."` | FFmpeg incompleto | Instalar el build completo (Windows: `winget install Gyan.FFmpeg` o "full" de gyan.dev) |
| `No se encontró "ffmpeg"` | No instalado o fuera del PATH | Instalar; en Windows cerrar y reabrir la terminal; o usar `FFMPEG_PATH` en `.env` |
| `node` no reconocido / error de versión | Node ausente o < 22.12 | Instalar Node LTS desde nodejs.org |
| El QR no aparece | La terminal no lo dibuja | Abrir http://localhost:3999 |
| El bot no responde | Número no habilitado, o mensaje antiguo (> 5 min) | Revisar `ALLOWED_NUMBERS`; ejecutar con `DEBUG=true` |
| `Otra copia del bot abrió esta misma sesión` | Dos bots abiertos | Cerrar la otra terminal |
| `El celular desconectó el bot` | Sesión eliminada en el celular | Borrar la carpeta `sessao/` y escanear de nuevo (o generar otro código) |
| `WhatsApp rechazó la conexión (403)` | Número posiblemente bloqueado | No hay arreglo en el código; usar otro número |
| La figura llegó sin sonido | Video sin audio, audio en silencio o WhatsApp rechazó el formato | El bot ya explica el motivo en la conversación; es el comportamiento esperado |
| `!som <enlace>` / `!fig <enlace>` falla | Los sitios cambian y rompen los descargadores | Intentar de nuevo; instalar `yt-dlp` como respaldo (`YTDLP_PATH`); actualizar dependencias |

## 8. Reglas para la IA al modificar el código

**Nunca:**
- Leer, mostrar, copiar o subir el contenido de `sessao/` — es el **login de la cuenta de WhatsApp**. También tiene números de teléfono de terceros.
- Mostrar o publicar el `.env` real del usuario. Usa `.env.example` como referencia.
- Hacer commit de `sessao/`, `.env`, `salida/` (ya están en `.gitignore` — mantenlo así).
- Tocar el parche de `proto.Message.encode` en `src/sound-sticker.ts` sin ejecutar las pruebas: tiene que dejar **todos los demás mensajes idénticos byte a byte** (hay una prueba para eso).
- Quitar el respaldo "manda sin sonido y explica el motivo". El usuario final nunca debe quedarse sin respuesta.
- Agregar servicio externo de conversión: la conversión es local por principio (privacidad).

**Siempre:**
- Mantener los textos para el usuario final en español, cortos y amigables.
- Usar `ConversionError` para errores cuyo mensaje va al usuario y `ToolError`/`Error` para errores solo de log.
- Ejecutar `npm run check` (tipos + pruebas; necesita FFmpeg instalado) después de modificar código.
- Actualizar `README.md`, `.env.example` y `HELP_TEXT` cuando cambien comandos o configuración.
- Seguir el estilo existente: TypeScript `strict`, ESM con imports terminados en `.js`, sin dependencias nuevas sin necesidad.

## 9. Comandos de desarrollo

```bash
npm start                                  # corre el bot
npm run converter -- video.mp4 [--entero] [--inicio 0:42-0:47] # convierte sin WhatsApp (salida en salida/)
npm run bench -- video.mp4                 # mide rendimiento
npm run typecheck                          # solo tipos
npm test                                   # solo pruebas
npm run check                              # tipos + pruebas (lo mismo que la CI)
```

Requisitos: Node ≥ 22.12, FFmpeg + ffprobe con libwebp, libopus, libx264. CI: `.github/workflows/test.yml` (Ubuntu, `npm run check`).
