# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
# Round 3: VITE_APP_MODE=public builds the read-only wiki variant,
# private (default) builds the full app. Passed via compose build args.
ARG VITE_APP_MODE=private
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
# --filter @pfl/web... (with "...") installs @pfl/web AND its workspace
# dependencies (@pfl/shared, e.g. zod). Plain --filter @pfl/web does not
# install @pfl/shared's own deps, so `tsc` fails with
# "Cannot find module 'zod'" (first homelab Docker build, 9 Dec 2026).
RUN pnpm install --filter @pfl/web... --prod=false
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
# build:public renames dist/index-public.html to dist/index.html; the
# plain build with VITE_APP_MODE=public would leave index-public.html.
RUN if [ "$VITE_APP_MODE" = "public" ]; then pnpm --filter @pfl/web build:public; else pnpm --filter @pfl/web build; fi

FROM nginx:1.27-alpine AS run
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
