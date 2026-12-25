@echo off
REM The Windows half of each hook's start line in hooks.json. A Mac, Linux or Git Bash shell runs
REM the script with bash and never gets here. PowerShell (Windows where Claude Code finds no Git
REM Bash) starts this file, which finds Git's own bash and passes stdin, args and the exit code on.
REM
REM Usage: run-hook.cmd <script name without .sh> [args...]

if "%~1"=="" (
    echo run-hook.cmd: missing script name >&2
    exit /b 1
)

set "HOOK_DIR=%~dp0"
set "GIT_BASH="

REM If Git's bash is here, use it. Never the bash.exe in System32 or WindowsApps: that one
REM starts Linux (WSL), which can't open these paths and can hang.
for %%B in ("%ProgramFiles%\Git\bin\bash.exe" "%ProgramFiles(x86)%\Git\bin\bash.exe" "%LOCALAPPDATA%\Programs\Git\bin\bash.exe") do if not defined GIT_BASH if exist "%%~B" set "GIT_BASH=%%~B"
if not defined GIT_BASH for /f "delims=" %%G in ('where git 2^>nul') do if not defined GIT_BASH if exist "%%~dpG..\bin\bash.exe" set "GIT_BASH=%%~dpG..\bin\bash.exe"
if not defined GIT_BASH for /f "delims=" %%B in ('where bash 2^>nul ^| findstr /i /v "\\System32\\ \\Sysnative\\ \\WindowsApps\\"') do if not defined GIT_BASH set "GIT_BASH=%%~B"

REM None found: skip the hook at once. The plugin still works, without what this hook adds.
if not defined GIT_BASH exit /b 0
"%GIT_BASH%" "%HOOK_DIR%%~1.sh" %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%
