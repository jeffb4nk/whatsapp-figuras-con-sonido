# Instalador e iniciador de 1 clic para Windows.
# Comprueba/instala Node.js y FFmpeg (vía winget), instala las dependencias, crea el .env y enciende el bot.
# Uso normal: doble clic en INICIAR-WINDOWS.bat. Para solo preparar (sin encender): -SoPreparar
param([switch]$SoPreparar)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location (Split-Path -Parent $PSScriptRoot)

function Escrever-Passo($texto) { Write-Host "`n>> $texto" -ForegroundColor Cyan }
function Escrever-Ok($texto) { Write-Host "   OK: $texto" -ForegroundColor Green }
function Escrever-Aviso($texto) { Write-Host "   $texto" -ForegroundColor Yellow }
function Parar-Com-Erro($texto) {
  Write-Host "`n$texto" -ForegroundColor Red
  if (-not $SoPreparar) { Read-Host "`nPresiona Enter para cerrar" | Out-Null }
  exit 1
}
function Atualizar-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Tem-Comando($nome) { [bool](Get-Command $nome -ErrorAction SilentlyContinue) }
function Instalar-Com-Winget($id, $nome) {
  if (-not (Tem-Comando 'winget')) {
    Parar-Com-Erro "No encontré winget para instalar $nome. Instala $nome manualmente y ejecuta de nuevo."
  }
  Escrever-Aviso "Instalando $nome (puede pedir permiso de Windows)..."
  winget install -e --id $id --accept-package-agreements --accept-source-agreements --silent
  Atualizar-Path
}
function Versao-Node {
  if (-not (Tem-Comando 'node')) { return $null }
  try { return [version]((node -v).TrimStart('v')) } catch { return $null }
}

Write-Host '=============================================' -ForegroundColor Green
Write-Host '   Figuras con sonido para WhatsApp' -ForegroundColor Green
Write-Host '=============================================' -ForegroundColor Green

# 1. Node.js 22.12+
Escrever-Passo 'Comprobando Node.js'
$minimo = [version]'22.12.0'
$versao = Versao-Node
if (-not $versao -or $versao -lt $minimo) {
  if ($versao) { Escrever-Aviso "Node.js $versao es antiguo (se necesita $minimo o más nuevo)." }
  Instalar-Com-Winget 'OpenJS.NodeJS.LTS' 'Node.js'
  $versao = Versao-Node
  if (-not $versao -or $versao -lt $minimo) {
    Parar-Com-Erro "No pude instalar Node.js. Descarga la versión LTS en https://nodejs.org, instálala y ejecuta de nuevo."
  }
}
Escrever-Ok "Node.js $versao"

# 2. FFmpeg con los encoders necesarios
Escrever-Passo 'Comprobando FFmpeg'
function FFmpeg-Completo {
  if (-not (Tem-Comando 'ffmpeg') -or -not (Tem-Comando 'ffprobe')) { return $false }
  $encoders = (ffmpeg -hide_banner -encoders 2>$null) -join "`n"
  return ($encoders -match 'libwebp_anim') -and ($encoders -match 'libopus') -and ($encoders -match 'libx264')
}
if (-not (FFmpeg-Completo)) {
  Instalar-Com-Winget 'Gyan.FFmpeg' 'FFmpeg'
  if (-not (FFmpeg-Completo)) {
    Parar-Com-Erro "FFmpeg no quedó disponible. Cierra esta ventana y abre INICIAR-WINDOWS.bat de nuevo (a veces Windows solo ve programas nuevos en una ventana nueva)."
  }
}
Escrever-Ok 'FFmpeg completo'

# 3. Dependencias del proyecto
Escrever-Passo 'Instalando las dependencias del bot'
$precisaInstalar = -not (Test-Path 'node_modules') -or
  ((Get-Item 'package-lock.json').LastWriteTime -gt (Get-Item 'node_modules').LastWriteTime)
if ($precisaInstalar) {
  npm ci --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { Parar-Com-Erro 'Falló la instalación de las dependencias. Revisa tu internet y ejecuta de nuevo.' }
  (Get-Item 'node_modules').LastWriteTime = Get-Date
}
Escrever-Ok 'dependencias listas'

# 4. Configuración
Escrever-Passo 'Comprobando la configuración (.env)'
if (-not (Test-Path '.env')) {
  Copy-Item '.env.example' '.env'
  if (-not $SoPreparar) {
    $nombre = Read-Host '   Nombre que aparecerá en las figuras (Enter para "Creada por Dexter")'
    if ($nombre.Trim()) {
      $conteudo = (Get-Content '.env' -Raw -Encoding UTF8) -replace '(?m)^STICKER_PACK_NAME=.*$', "STICKER_PACK_NAME=$($nombre.Trim())"
      [IO.File]::WriteAllText((Join-Path (Get-Location) '.env'), $conteudo, (New-Object System.Text.UTF8Encoding $false))
    }
  }
  Escrever-Ok '.env creado (se puede cambiar después abriendo el archivo .env en el Bloc de notas)'
} else {
  Escrever-Ok '.env ya existe'
}

if ($SoPreparar) { Escrever-Ok 'todo listo (modo -SoPreparar: el bot no se encendió)'; exit 0 }

# 5. Encender el bot
Escrever-Passo 'Encendiendo el bot'
if (-not (Test-Path 'sessao\creds.json')) {
  Write-Host '   La primera vez, el navegador se abrirá con un código QR.' -ForegroundColor White
  Write-Host '   En el celular del bot: WhatsApp > Configuración > Dispositivos vinculados > Vincular un dispositivo.' -ForegroundColor White
}
Write-Host '   Para apagar el bot, cierra esta ventana o presiona Ctrl + C.' -ForegroundColor White
$env:ABRIR_QR = 'true'
npm start
if ($LASTEXITCODE -ne 0) { Read-Host "`nEl bot se detuvo con un error. Presiona Enter para cerrar" | Out-Null }
