FROM node:20-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S cwd && adduser -S cwd -G cwd
COPY --from=deps /app/node_modules ./node_modules
COPY package*.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY db ./db
RUN mkdir -p /app/uploads /app/backups && chown -R cwd:cwd /app
USER cwd
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://127.0.0.1:4173/api/health || exit 1
CMD ["sh", "-c", "node scripts/migrate.js && node scripts/seed.js && node src/server.js"]
