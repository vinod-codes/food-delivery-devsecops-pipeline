# syntax=docker/dockerfile:1
# FoodFleet — multi-stage Docker build.
# Stage 1 installs production dependencies only; stage 2 runs the app as a
# non-root user with a healthcheck. No secrets are baked into the image.
# Base image is pinned to Node.js 24.23.0: the 30 Nov 2026 LTS release, the
# current 24.x line (npm 11.21.3). The CVE-2026-106072 fix landed in the
# 24.22.3 security release (11 Nov 2026) and is included here. Re-pin
# deliberately on the next Node.js release; do not float back to node:24-alpine.

FROM node:24.23.0-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:24.23.0-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
# node:24-alpine already ships a non-root "node" user (uid 1000).
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "src/server.js"]
