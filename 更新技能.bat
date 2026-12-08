@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

REM ============================================================
REM  VEVOR 技能一键更新（从公司内网入口 vevor.nextai.pub 下载，无需 GitHub）
REM  双击运行即可。以后有新版也可重复双击本脚本。
REM ============================================================

REM 技能安装目录（默认 Codex skills，可改为你的实际目录）
set "SKILL_DIR=%USERPROFILE%\.codex\skills"
if not "%~1"=="" set "SKILL_DIR=%~1"

set "BASE_URL=https://vevor.nextai.pub/skills"
set "TMP_TAR=%TEMP%\vevor-agent-skills.tar.gz"

echo 正在从公司内网入口下载最新技能包...
curl.exe -L -sS --connect-timeout 15 -o "%TMP_TAR%" "%BASE_URL%/latest.tar.gz"
if errorlevel 1 (
  echo.
  echo [失败] 下载失败，请检查网络后重试。
  echo        如果公司内网入口不通，可手动从 GitHub 下载：
  echo        https://github.com/cnshenyi/vevor-agent-skills/releases/latest
  pause
  exit /b 1
)

echo 正在解压到 %SKILL_DIR% ...
if not exist "%SKILL_DIR%" mkdir "%SKILL_DIR%"
tar -xzf "%TMP_TAR%" -C "%SKILL_DIR%"
if errorlevel 1 (
  echo.
  echo [失败] 解压失败，请确认 Windows 10/11（自带 tar）。
  pause
  exit /b 1
)

del "%TMP_TAR%" >nul 2>&1

echo.
echo ============================================================
echo  ✅ 更新完成！
echo.
echo  下一步（第一次做）：
echo     node "%SKILL_DIR%\vevor-ads\scripts\login.mjs"
echo   会弹出浏览器，扫钉钉码登录即可。
echo.
echo  以后有新版本，运行下面命令自动更新（或再双击本脚本）：
echo     node "%SKILL_DIR%\shared\update.mjs"
echo ============================================================
pause
