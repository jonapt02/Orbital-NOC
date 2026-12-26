FROM node:22-bookworm-slim AS frontend-build

WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY app/frontend/ ./app/frontend/
RUN npm run build

FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ORBITAL_INSTANCE_DIR=/data/instance \
    ORBITAL_VAULTS_DIR=/data/vaults

WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/
COPY app.py config.py ./
COPY --from=frontend-build /build/app/static/vendor/ ./app/static/vendor/
COPY ["vaults/Orbital-Vault/Bienvenido a Orbital NOC.md", "/app/seed/Bienvenido a Orbital NOC.md"]
COPY docker-entrypoint.sh /usr/local/bin/orbital-entrypoint

RUN mkdir -p /data/instance /data/vaults \
    && chown -R 10001:10001 /data \
    && chmod 755 /usr/local/bin/orbital-entrypoint

USER 10001:10001
EXPOSE 5000

ENTRYPOINT ["/usr/local/bin/orbital-entrypoint"]
CMD ["waitress-serve", "--listen=0.0.0.0:5000", "--call", "app:create_app"]
