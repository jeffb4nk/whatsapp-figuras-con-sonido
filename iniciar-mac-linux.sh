#!/usr/bin/env bash
# Instala lo que falte y enciende el bot en macOS o Linux.
# Uso: abre la terminal en esta carpeta y ejecuta:  bash iniciar-mac-linux.sh
# Para solo preparar (sin encender):                bash iniciar-mac-linux.sh --so-preparar
set -euo pipefail
cd "$(dirname "$0")"

passo() { printf '\n\033[36m>> %s\033[0m\n' "$1"; }
ok() { printf '   \033[32mOK: %s\033[0m\n' "$1"; }
erro() { printf '\n\033[31m%s\033[0m\n' "$1"; exit 1; }
tem() { command -v "$1" >/dev/null 2>&1; }

instalar() { # instalar <pacote-brew> <pacote-apt>
  if tem brew; then brew install "$1"
  elif tem apt-get; then sudo apt-get update && sudo apt-get install -y "$2"
  elif tem dnf; then sudo dnf install -y "$2"
  else erro "No sé instalar $1 en este sistema. Instálalo manualmente y ejecuta de nuevo."; fi
}

echo '============================================='
echo '   Figuras con sonido para WhatsApp'
echo '============================================='

passo 'Comprobando Node.js'
versao_ok() { tem node && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)'; }
if ! versao_ok; then
  if tem brew; then brew install node; else
    erro "Se necesita Node.js 22.12 o más nuevo. Instala la versión LTS en https://nodejs.org (o con nvm) y ejecuta de nuevo."
  fi
  versao_ok || erro "El Node.js instalado aún es antiguo. Instala la versión LTS en https://nodejs.org."
fi
ok "Node.js $(node -v)"

passo 'Comprobando FFmpeg'
ffmpeg_ok() { tem ffmpeg && tem ffprobe && ffmpeg -hide_banner -encoders 2>/dev/null | grep -q libwebp_anim && ffmpeg -hide_banner -encoders 2>/dev/null | grep -q libopus && ffmpeg -hide_banner -encoders 2>/dev/null | grep -q libx264; }
if ! ffmpeg_ok; then instalar ffmpeg ffmpeg; fi
ffmpeg_ok || erro "El FFmpeg instalado no tiene libwebp, libopus y libx264. Instala un FFmpeg completo."
ok 'FFmpeg completo'

passo 'Instalando las dependencias del bot'
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules ]; then
  npm ci --no-audit --no-fund
  touch node_modules
fi
ok 'dependencias listas'

passo 'Comprobando la configuración (.env)'
if [ ! -f .env ]; then
  cp .env.example .env
  if [ "${1:-}" != "--so-preparar" ] && [ -t 0 ]; then
    read -r -p '   Nombre que aparecerá en las figuras (Enter para "Creada por Dexter"): ' nombre
    if [ -n "${nombre// }" ]; then
      node -e 'const fs=require("fs");fs.writeFileSync(".env",fs.readFileSync(".env","utf8").replace(/^STICKER_PACK_NAME=.*$/m,"STICKER_PACK_NAME="+process.argv[1]))' "$nombre"
    fi
  fi
  ok '.env creado (se puede cambiar después editando el archivo .env)'
else
  ok '.env ya existe'
fi

if [ "${1:-}" = "--so-preparar" ]; then ok 'todo listo (el bot no se encendió)'; exit 0; fi

passo 'Encendiendo el bot'
[ -f sessao/creds.json ] || echo '   La primera vez, el navegador se abrirá con un código QR. En el celular del bot: WhatsApp > Configuración > Dispositivos vinculados > Vincular un dispositivo.'
echo '   Para apagar el bot, presiona Ctrl + C.'
ABRIR_QR=true npm start
