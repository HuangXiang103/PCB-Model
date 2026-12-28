@echo off
setlocal
pushd "%~dp0" || exit /b 1
echo PCB Qwen3 4B - Windows x64 setup
echo Checking Node.js ...
powershell.exe -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; try { $p=Join-Path (Get-Location) 'runtime\node.exe'; $h='9a4eb5f1c29c6a2e93852ead46b999e284a6a5ca8bab4d4e241d587d025a52de'; if(!(Test-Path -LiteralPath $p)) { $t=$p+'.'+[guid]::NewGuid().ToString('N')+'.partial'; & ($env:SystemRoot+'\System32\curl.exe') -fLsS --retry 3 --connect-timeout 30 --proto '=https' --proto-redir '=https' -o $t https://github.com/HuangXiang103/PCB-Model/releases/download/v2.0.0/node.exe; if($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $t).Hash -ne $h){throw 'Node download or SHA-256 verification failed'}; [IO.File]::Move($t,$p) }; if((Get-FileHash -LiteralPath $p).Hash -ne $h){throw 'Unexpected runtime/node.exe, keeping existing file.'} } catch {Write-Host $_; exit 1}"
if errorlevel 1 goto failed
".\runtime\node.exe" setup.mjs %*
if errorlevel 1 goto failed
popd
if "%~1"=="" pause
exit /b 0
:failed
echo Setup failed. Check the message above and run setup.cmd again to resume.
popd
if "%~1"=="" pause
exit /b 1
