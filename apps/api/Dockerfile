FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci --workspace=apps/api --include-workspace-root

COPY apps/api ./apps/api
RUN npm --workspace=apps/api run build

FROM node:22-alpine AS runner
WORKDIR /app/apps/api
ENV NODE_ENV=production

COPY --from=base /app/node_modules /app/node_modules
COPY --from=base /app/apps/api/dist ./dist
COPY --from=base /app/apps/api/src/db/migrations ./dist/db/migrations
COPY --from=base /app/apps/api/package.json ./package.json

EXPOSE 4000
CMD ["node", "dist/server.js"]
