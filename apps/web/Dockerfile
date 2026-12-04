FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

FROM base AS build
COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY pnpm-lock.yaml* ./
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
COPY packages/db/package.json packages/db/
COPY packages/core/package.json packages/core/
COPY packages/einvoice/package.json packages/einvoice/
COPY packages/mcp-cli/package.json packages/mcp-cli/
COPY packages/sdk/package.json packages/sdk/
RUN pnpm install --frozen-lockfile --filter @openpo/web...
COPY packages/einvoice ./packages/einvoice
COPY apps/web ./apps/web
RUN pnpm --filter @openpo/einvoice build
ARG NEXT_PUBLIC_OPENPO_API_URL=http://localhost:8787
ENV NEXT_PUBLIC_OPENPO_API_URL=$NEXT_PUBLIC_OPENPO_API_URL
RUN pnpm --filter @openpo/web build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
EXPOSE 3000
USER node
CMD ["node", "apps/web/server.js"]
