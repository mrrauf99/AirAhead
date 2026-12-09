# Backend API for Cloud Run. Build from the project root.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    OMP_NUM_THREADS=1 \
    OPENBLAS_NUM_THREADS=1

# LightGBM needs the OpenMP runtime, which the slim image does not include.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -r /var/lib/apt/lists/*

WORKDIR /app

COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY data/aqi_dataset.parquet data/counties.parquet data/live_geography.json data/
COPY models/aqi_next_day.txt models/aqi_next_day_metadata.json \
     models/aqi_1_to_30_days.txt models/aqi_1_to_30_days_metadata.json models/
COPY reports/replay_errors.json reports/meteo_validation_2026.json reports/
COPY src/*.py src/
COPY backend/*.py backend/cities.json backend/

# DuckDB may spill large queries to .tmp in the working directory.
RUN useradd --system --no-create-home app && mkdir .tmp && chown app .tmp
USER app

# Cloud Run sends requests to $PORT, 8080 by default.
CMD ["sh", "-c", "exec uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8080} --workers 1"]
