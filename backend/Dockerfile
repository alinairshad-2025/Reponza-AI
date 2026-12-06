# The backend as a container. Used by free hosts such as Render; git is needed to download repositories.
FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
RUN useradd --create-home --uid 10001 reponza && mkdir -p /app/data && chown -R reponza /app
USER reponza

ENV PORT=8000
# --proxy-headers: behind the host's proxy, use the visitor's real address (for the rate limits)
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]
