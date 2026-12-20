@echo off
set TEMP=E:\.tmp
set TMP=E:\.tmp
set npm_config_cache=E:\.npm-cache
set NODE_ENV=production
cd /d E:\omni-hub
start "OmniHub Server" /min cmd /c "node server\index.cjs"
timeout /t 2 /nobreak >nul
.\node_modules\.bin\electron.cmd .
