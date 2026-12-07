# Trevlora web app. Build from the repository root:
#   docker build -f apps/web/Dockerfile -t trevlora-web \
#     --build-arg NEXT_PUBLIC_TREVLORA_API_URL=https://api.example.com .
# NEXT_PUBLIC_* values are baked into the JavaScript at build time.
FROM node:22-slim
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --filter "@trevlora/web..."
ARG NEXT_PUBLIC_TREVLORA_API_URL
ARG NEXT_PUBLIC_TREVLORA_CONTRACT_ID
ENV NEXT_PUBLIC_TREVLORA_API_URL=$NEXT_PUBLIC_TREVLORA_API_URL \
    NEXT_PUBLIC_TREVLORA_CONTRACT_ID=$NEXT_PUBLIC_TREVLORA_CONTRACT_ID \
    NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @trevlora/sdk build \
 && pnpm --filter @trevlora/ui build \
 && pnpm --filter @trevlora/web build
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER node
WORKDIR /app/apps/web
CMD ["node_modules/.bin/next", "start"]
