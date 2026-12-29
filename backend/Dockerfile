# Build from the repository root: docker build -f backend/Dockerfile .
FROM node:24-alpine AS dashboard
WORKDIR /app/dashboard
COPY dashboard/package.json dashboard/package-lock.json ./
RUN npm ci
COPY dashboard ./
RUN npm run build

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/openapi.yaml ./
COPY backend/db ./db
COPY backend/scripts ./scripts
COPY backend/src ./src
COPY backend/public ./public
COPY prompts /app/prompts
COPY --from=dashboard /app/dashboard/dist /app/dashboard/dist
USER node
EXPOSE 3000
CMD ["sh", "-c", "node scripts/migrate.js && exec node src/server.js"]
