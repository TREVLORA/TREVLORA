# Trevlora document service. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t trevlora-api .
FROM node:22-slim
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --filter "@trevlora/api..." \
 && pnpm --filter @trevlora/sdk build \
 && pnpm --filter @trevlora/api build
ENV NODE_ENV=production PORT=8787
EXPOSE 8787
USER node
CMD ["node", "apps/api/dist/main.js"]
