# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --filter @pfl/api --prod=false
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @pfl/api build

FROM node:24-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --filter @pfl/api --prod
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/drizzle apps/api/drizzle
# tsc tidak menyalin JSON: SEMUA *.json di src/db harus disalin ke
# dist/db/ supaya script bulk-apply (seed, work-additions,
# character-portraits, person-socials, person-photos, cover-fill,
# detail-backfill, comic-classification, person-credits,
# character-galleries, ...) bisa membacanya di container. Pola
# wildcard (v1.8.8) supaya JSON baru tidak terulang jadi ENOENT di
# container seperti person-credits.json di v1.8.6 — JANGAN kembali
# ke daftar COPY per file.
COPY --from=build /app/apps/api/src/db/*.json apps/api/dist/db/
# Script bulk apply (sekali jalan setelah deploy, --dry-run dulu):
#   node apps/api/dist/scripts/apply-character-portraits.js
#   node apps/api/dist/scripts/apply-person-socials.js
#   node apps/api/dist/scripts/apply-detail-backfill.js
#   node apps/api/dist/scripts/apply-comic-classification.js
#   node apps/api/dist/scripts/apply-work-additions.js
#   node apps/api/dist/scripts/apply-person-photos.js
#   node apps/api/dist/scripts/apply-cover-fill.js
#   node apps/api/dist/scripts/apply-person-credits.js
#   node apps/api/dist/scripts/apply-character-galleries.js
COPY --from=build /app/apps/api/dist/scripts apps/api/dist/scripts
RUN mkdir -p /data/database /data/storage
EXPOSE 3001
CMD ["node", "apps/api/dist/index.js"]
