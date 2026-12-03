FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci --include=dev --workspace=apps/api --include-workspace-root

COPY apps/api ./apps/api
RUN npm --workspace=apps/api run build

FROM node:22-alpine AS runner
WORKDIR /app/apps/api
ENV NODE_ENV=production

COPY package.json package-lock.json /app/
COPY apps/api/package.json /app/apps/api/package.json
COPY apps/web/package.json /app/apps/web/package.json
RUN cd /app && npm ci --omit=dev --workspace=apps/api --include-workspace-root && npm cache clean --force

COPY --from=base /app/apps/api/dist ./dist
COPY --from=base /app/apps/api/src/db/migrations ./dist/db/migrations
COPY --from=base /app/apps/api/package.json ./package.json

EXPOSE 4000
CMD ["node", "dist/server.js"]
