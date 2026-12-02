# syntax=docker/dockerfile:1
# Build context is the repository root (see infra/docker-compose.yml).
FROM node:22-alpine AS build
RUN npm install -g pnpm@9.15.0
WORKDIR /repo
COPY pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/config/package.json packages/config/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile=false --filter @nexora/web...
COPY packages/shared packages/shared
COPY packages/config packages/config
COPY apps/web apps/web
RUN pnpm --filter @nexora/web build

FROM nginx:alpine AS runtime
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 80
