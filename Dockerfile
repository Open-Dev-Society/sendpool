FROM node:22-bookworm-slim
RUN corepack enable && corepack prepare pnpm@10.33.4 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
# The dashboard shows these pages.
COPY docs ./docs
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @opendevsociety/sendpool-dashboard build
ENV NODE_ENV=production
ENV PORT=8787
ENV DATABASE_PATH=/data/sendpool.sqlite
ENV SENDPOOL_DASHBOARD_DIST=/app/packages/dashboard/dist
VOLUME /data
EXPOSE 8787
CMD ["node", "packages/server/src/node.ts"]
