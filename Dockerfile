# Debian, not Alpine: the SuperDoc SDK ships a native binary that needs glibc.
FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund

# The source code is mounted by compose.yaml, so it is not copied here.
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/
ENTRYPOINT ["docker-entrypoint.sh"]
