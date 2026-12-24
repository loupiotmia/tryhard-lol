@echo off
setlocal
title tryhard.app - premier lancement
cd /d "%~dp0"

echo.
echo  tryhard.app - premier lancement
echo  -------------------------------
echo.

where node >nul 2>nul
if errorlevel 1 goto :nonode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 goto :nonode

echo  [1/2] Installation (quelques minutes, connexion internet requise)...
call npm ci --no-fund --no-audit
if errorlevel 1 goto :fail
rem Telecharge Electron et ffmpeg si npm a bloque leurs scripts d'installation.
if exist "node_modules\electron\install.js" node "node_modules\electron\install.js"
if errorlevel 1 goto :fail
if not exist "node_modules\ffmpeg-static\ffmpeg.exe" node "node_modules\ffmpeg-static\install.js"
if errorlevel 1 goto :fail

echo.
echo  [2/2] Ouverture de l'application.
echo.
echo  L'assistant te demande :
echo    - ton Riot ID (Nom + Tag) et ton serveur ;
echo    - ta cle API Riot, avec les etapes pour l'obtenir ;
echo    - tes champions, tes axes de travail et ton planning (exemples modifiables) ;
echo    - s'il faut garder ou supprimer tes videos originales apres compression.
echo.
echo  Les prochaines fois, utilise "2 - Lancer tryhard.bat".
echo.
call npm start
if errorlevel 1 goto :fail
exit /b 0

:nonode
echo  Node.js 22 ou plus recent est necessaire.
echo  1. Installe la version LTS depuis https://nodejs.org (la page va s'ouvrir).
echo  2. Relance ensuite ce fichier.
start "" https://nodejs.org/fr/download
pause
exit /b 1

:fail
echo.
echo  Quelque chose a echoue. Le message d'erreur est juste au-dessus.
echo  Verifie ta connexion internet, puis relance ce fichier.
pause
exit /b 1
