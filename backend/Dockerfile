FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY openapi.yaml ./
COPY db ./db
COPY scripts ./scripts
COPY src ./src
USER node
EXPOSE 3000
CMD ["sh", "-c", "node scripts/migrate.js && exec node src/server.js"]
