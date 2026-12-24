# Two images from one file: "api" and "web". Built by deploy/auxzon.
FROM node:22-bookworm-slim AS node

FROM node AS source
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY . .

FROM source AS api-build
RUN npx tsc -p apps/api/tsconfig.json
FROM source AS web-build
# The address of the API is fixed when the web app is built. It is the name inside the private network.
RUN API_URL=http://api:4000 npm run build -w apps/web

# Only what each part needs to run.
FROM source AS api-parts
RUN npm ci --no-audit --no-fund --omit=dev -w apps/api
FROM source AS web-parts
RUN npm ci --no-audit --no-fund --omit=dev -w apps/web

# Ubuntu 24.04 has the PostgreSQL 16 tools and age, which the backup needs, in its own packages.
FROM ubuntu:24.04 AS api
RUN apt-get update -q && apt-get install -yq --no-install-recommends ca-certificates libstdc++6 postgresql-client-16 age fonts-liberation fonts-noto-core && rm -rf /var/lib/apt/lists/* \
  && groupadd --gid 10001 app && useradd --uid 10001 --gid app --no-create-home app && install -d -o app -g app -m 700 /backups && install -d -m 755 /run/reader
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app/apps/api
COPY --from=api-parts /app/node_modules /app/node_modules
COPY --from=api-build /app/apps/api/dist/src ./dist/src
COPY apps/api/migrations ./migrations
COPY apps/api/package.json ./
ENV NODE_ENV=production
USER app
CMD ["node", "dist/src/main.js"]

FROM node AS web
WORKDIR /app/apps/web
COPY --from=web-parts /app/node_modules /app/node_modules
COPY --from=web-build /app/apps/web/.next ./.next
COPY apps/web/public ./public
COPY apps/web/package.json apps/web/next.config.ts ./
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
USER node
CMD ["node", "/app/node_modules/next/dist/bin/next", "start", "-p", "3000"]
