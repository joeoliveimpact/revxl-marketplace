: << 'CMDBLOCK'
@echo off
REM Cross-platform polyglot wrapper for hook scripts.
REM hooks.json picks the half: a Mac, Linux or Git Bash shell starts this file with bash, which
REM skips to the part after CMDBLOCK; PowerShell (Windows where Claude Code finds no Git Bash)
REM starts it as a batch file, which runs the part below.
REM
REM Hook scripts use extensionless filenames (e.g. "session-start" not
REM "session-start.sh") so Claude Code's Windows auto-detection -- which
REM prepends "bash" to any command containing .sh -- doesn't interfere.
REM
REM Usage: run-hook.cmd <script-name> [args...]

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
REM A batch file sees nine arguments at a time, so the first eight are kept and the rest shifted in: 16
REM in all. No goto loop: with this file's Unix line endings cmd.exe can miss a label.
set "HOOK_NAME=%~1"
set HOOK_ARGS=%2 %3 %4 %5 %6 %7 %8 %9
shift
shift
shift
shift
shift
shift
shift
shift
"%GIT_BASH%" "%HOOK_DIR%%HOOK_NAME%" %HOOK_ARGS% %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%
CMDBLOCK

# Mac, Linux and Git Bash: run the named script. hooks.json starts this file with `bash`,
# because it is stored without permission to run and a Mac refuses to start it directly.
# Always exit 0, as the Windows half does: exit code 2 from a hook would block the tool call.
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SCRIPT_NAME="$1"
shift
bash "${SCRIPT_DIR}/${SCRIPT_NAME}" "$@"
exit 0
