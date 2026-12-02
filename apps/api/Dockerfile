# syntax=docker/dockerfile:1
# Build context is the repository root (see infra/docker-compose.yml).
FROM node:22-alpine AS build
RUN npm install -g pnpm@9.15.0
WORKDIR /repo
COPY pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/config/package.json packages/config/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile=false --filter @nexora/api...
COPY packages/shared packages/shared
COPY packages/config packages/config
COPY apps/api apps/api
RUN pnpm --filter @nexora/shared build && pnpm --filter @nexora/api build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo /repo
WORKDIR /repo/apps/api
EXPOSE 3000
CMD ["node", "dist/main.js"]
