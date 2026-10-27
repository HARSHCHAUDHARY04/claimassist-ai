FROM node:20-alpine

ENV NODE_ENV=production
WORKDIR /app

# Install only production deps from the lockfile (reproducible builds).
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY . .

# Don't run as root inside the container.
RUN mkdir -p storage/uploads && chown -R node:node /app
USER node

EXPOSE 5001

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:5001/health || exit 1

CMD ["node", "src/index.js"]
