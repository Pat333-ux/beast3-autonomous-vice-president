
# ==========================================
# BEAST 3.0 AUTONOMOUS VICE PRESIDENT
# Multi-Stage Production Dockerfile
# ==========================================

# Stage 1: Build the application
FROM node:22-alpine AS builder

WORKDIR /app

# Copy dependency manifests
COPY package.json package-lock.json ./

# Install exact dependencies
RUN npm ci

# Copy application source
COPY tsconfig.json ./
COPY src ./src

# Compile TypeScript
RUN npm run build


# Stage 2: Production runtime
FROM node:22-alpine AS production

ENV NODE_ENV=production
ENV APP_PORT=3000
ENV APP_HOST=0.0.0.0

WORKDIR /app

# Copy dependency manifests
COPY package.json package-lock.json ./

# Install production dependencies only
RUN npm ci --omit=dev && npm cache clean --force

# Copy compiled application
COPY --from=builder /app/dist ./dist

# Create an unprivileged application user
RUN addgroup -S beast3 && \
    adduser -S beast3 -G beast3 && \
    chown -R beast3:beast3 /app

# Run without root privileges
USER beast3

# Expose application port
EXPOSE 3000

# Container health check
HEALTHCHECK --interval=30s \
    --timeout=5s \
    --start-period=20s \
    --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Start application
CMD ["node", "dist/index.js"]
