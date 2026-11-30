# syntax=docker/dockerfile:1
# FoodFleet — multi-stage Docker build.
# Stage 1 installs production dependencies only; stage 2 runs the app as a
# non-root user with a healthcheck. No secrets are baked into the image.
# Base image is pinned to Node.js 24.22.3: the 11 Nov 2026 security release
# (16 CVEs fixed, 7 High — HTTP/2 and TLS). Re-pin deliberately on the next
# Node.js security release; do not float back to node:24-alpine.

FROM node:24.22.3-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:24.22.3-alpine AS runtime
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
