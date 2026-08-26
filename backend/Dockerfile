# ── Synergy AI backend — Django 5 + Ninja (async) + CrewAI ──────────────────
FROM python:3.10-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Dependencies first for layer caching
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# ── Compiler tool-chain ──────────────────────────────────────────────────────
# Required by assignments/execution.py to serve the Run button for:
#   • C         → gcc
#   • C++       → g++
#   • Java      → openjdk-21-jdk-headless (javac + java) — only JDK in Trixie
#   • JavaScript→ nodejs (Node 20 LTS via NodeSource)
#   • Python    → already the base image interpreter
RUN apt-get update && apt-get install -y --no-install-recommends \
        gcc \
        g++ \
        openjdk-21-jdk-headless \
        curl \
        ca-certificates \
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# Application code
COPY . .

# Static assets for Django admin (WhiteNoise serves them)
RUN SECRET_KEY=build-only DEBUG=False python manage.py collectstatic --noinput

EXPOSE 8000

# Apply migrations, then serve ASGI (async Ninja views need an ASGI worker)
CMD ["sh", "-c", "python manage.py migrate --noinput && gunicorn synergy_core.asgi:application -k uvicorn.workers.UvicornWorker -b 0.0.0.0:8000 -w 2 --timeout 300"]
