# ─────────────────────────────────────────────────────────────────────────────
# SynthMon Regional Worker — Dockerfile
# Base: Official Playwright image — MUST match playwright version in
#       package.json exactly (currently 1.58.2) so the bundled Chromium binary
#       is compatible with the npm package.
# ─────────────────────────────────────────────────────────────────────────────

FROM mcr.microsoft.com/playwright:v1.58.2-jammy

# ── System / non-root user setup ─────────────────────────────────────────────
# The Playwright base image ships with a "pwuser" group; we create our own
# non-root user to follow least-privilege principles.
RUN groupadd --gid 1001 synthmon && \
    useradd --uid 1001 --gid synthmon --shell /bin/bash --create-home synthmon

WORKDIR /app

# ── Install Node dependencies ─────────────────────────────────────────────────
# Copy package files first to leverage Docker layer caching
COPY package.json package-lock.json* ./

# --ignore-scripts skips the npm postinstall hook so Chromium is not re-downloaded.
# The Playwright base image already ships the correct binary; we just register it.
RUN npm ci --ignore-scripts && \
    npx playwright install chromium && \
    npx playwright install-deps chromium

# ── Copy source & build ───────────────────────────────────────────────────────
COPY tsconfig.json ./
COPY src/ ./src/

RUN npm run build
RUN npm prune --omit=dev
# ── Runtime ───────────────────────────────────────────────────────────────────
# Pass these env vars at runtime via docker run -e or docker-compose:
#   MAIN_SERVER_URL          SynthMon server URL                    (required)
#   WORKER_REGION            Logical region label e.g. "us-east"   (required)
#   WORKER_NAME              Unique worker display name             (required)
#   AZURE_STORAGE_ACCOUNT    Azure storage account name             (optional — enables screenshots)
#   AZURE_STORAGE_KEY        Azure storage account key              (optional — enables screenshots)
#   AZURE_STORAGE_CONTAINER  Container name (default: synthetic-screenshots)
#   MAX_CONCURRENCY          Max parallel jobs      (default: 5)
#   POLL_INTERVAL            Job poll interval secs (default: 5)
#   JOB_TIMEOUT_MS           Per-job timeout ms     (default: 120000)

# Drop to non-root user
USER synthmon

# Health check — Docker will call GET /health every 30 s
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/health', r => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

EXPOSE 3000

CMD ["node", "dist/index.js"]
