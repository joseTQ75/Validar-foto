@echo off
setlocal
rem Acceso directo en el Escritorio para el Validador de Foto - UAndina
rem Uso: copia TODA esta carpeta a la otra maquina y haz doble clic en este archivo.

set "APP=%~dp0index.html"
set "ICO=%~dp0foto-icono.ico"

if not exist "%APP%" (
  echo No se encontro index.html junto a este archivo.
  echo Copia TODA la carpeta, no solo este archivo.
  pause
  exit /b 1
)

if not exist "%ICO%" (
  echo Aviso: no se encontro foto-icono.ico, se creara el acceso sin icono propio.
  set "ICO="
)

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws=New-Object -ComObject WScript.Shell; $esc=[Environment]::GetFolderPath('Desktop'); $ruta=Join-Path $esc 'Validador de Foto - UAndina.lnk'; if (Test-Path $ruta) { Remove-Item $ruta -Force }; $acc=$ws.CreateShortcut($ruta); $acc.TargetPath=$env:APP; if ($env:ICO -ne '') { $acc.IconLocation=($env:ICO + ',0') }; $acc.WorkingDirectory=Split-Path $env:APP -Parent; $acc.Description='Validador de Foto - Carne Universitario (UAndina)'; $acc.Save(); Write-Host ('Acceso creado: '+$ruta); Write-Host ('Icono usado: '+$env:ICO)"

if %errorlevel% neq 0 (
  echo Hubo un error al crear el acceso directo.
  pause
  exit /b 1
)

echo.
echo Listo. Busca en tu Escritorio: Validador de Foto - UAndina
echo Al abrirlo se usa tu navegador, sin internet.
where ie4uinit >nul 2>nul
if %errorlevel% equ 0 ie4uinit -show
pause
