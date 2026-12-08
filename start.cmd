@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    echo Missing Python environment. See Fresh setup in README.md.
    pause
    exit /b 1
)
for %%F in (
    "frontend\node_modules\vite\bin\vite.js"
    "backend\cities.json"
    "data\live_geography.json"
    "data\counties.parquet"
    "data\aqi_dataset.parquet"
    "models\aqi_next_day.txt"
    "models\aqi_1_to_30_days.txt"
    "reports\replay_errors.json"
) do if not exist "%%~F" (
    echo Missing %%~F. See README.md for setup.
    pause
    exit /b 1
)
set "OMP_NUM_THREADS=1"
set "OPENBLAS_NUM_THREADS=1"
where.exe node.exe >nul 2>&1 || (
    echo Install Node.js first. See README.md.
    pause
    exit /b 1
)
".venv\Scripts\python.exe" -B -m backend.dev
if errorlevel 1 (
    pause
    exit /b 1
)
