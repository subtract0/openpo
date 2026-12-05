FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY pnpm-lock.yaml* ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/core/package.json packages/core/
COPY packages/einvoice/package.json packages/einvoice/
COPY packages/mcp-cli/package.json packages/mcp-cli/
COPY packages/sdk/package.json packages/sdk/
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm --filter @openpo/api... build && pnpm deploy --filter=@openpo/api --prod /prod/api

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /prod/api ./
COPY --from=build /app/packages/db/migrations ./migrations
RUN mkdir -p /var/lib/openpo-worm && chown -R node:node /var/lib/openpo-worm
EXPOSE 8787
USER node
CMD ["node", "dist/index.js"]
