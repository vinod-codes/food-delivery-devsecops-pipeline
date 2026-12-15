# syntax=docker/dockerfile:1
# FoodFleet — multi-stage Docker build.
# Stage 1 installs production dependencies only; stage 2 runs the app as a
# non-root user with a healthcheck. No secrets are baked into the image.
# Base image is pinned to Node.js 24.24.0: the 9 Dec 2026 security
# release for the 24.x Maintenance LTS line (npm 11.21.3), fixing the
# December 2026 CVE batch (17 issues across the 22.x/24.x/26.x lines).
# Node.js 26.15.0 is the Active LTS line; move to 26.x only after the
# test suite has been run on it. Re-pin deliberately on the next Node.js
# security release; do not float back to node:24-alpine.

FROM node:24.24.0-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: the Express dependency tree needs no install
# scripts, so none are allowed to run. That removes a whole class of
# supply-chain attacks (a compromised dependency executing code at
# install time) from the image build.
RUN npm ci --omit=dev --ignore-scripts

FROM node:24.24.0-alpine AS runtime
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
