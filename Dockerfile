
FROM node:20-alpine

ENV NODE_ENV=production

WORKDIR /app

# Enable the project's package manager
RUN corepack enable && corepack prepare pnpm@10.18.3 --activate

# Copy dependency manifests
COPY package.json pnpm-lock.yaml ./

# Install production dependencies
RUN pnpm install --prod --frozen-lockfile

# Copy application source
COPY . .

# Backend port
EXPOSE 8080

# Start Cuberoxy
CMD ["pnpm", "start"]
