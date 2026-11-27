# syntax=docker/dockerfile:1
# FoodFleet — multi-stage Docker build.
# Stage 1 installs production dependencies only; stage 2 runs the app as a
# non-root user with a healthcheck. No secrets are baked into the image.

FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
# node:20-alpine already ships a non-root "node" user (uid 1000).
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "src/server.js"]
