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
# tsc does not copy JSON: seed-data.json must be placed next to the
# compiled seed script or `node dist/db/seed.js` fails with ENOENT.
COPY --from=build /app/apps/api/src/db/seed-data.json apps/api/dist/db/seed-data.json
# v1.7.3: script bulk apply portrait + datanya — dijalankan sekali
# setelah deploy lewat `docker compose exec api node
# apps/api/dist/scripts/apply-character-portraits.js`.
COPY --from=build /app/apps/api/dist/scripts apps/api/dist/scripts
COPY --from=build /app/apps/api/src/db/character-portraits.json apps/api/dist/db/character-portraits.json
# v1.7.4: script bulk apply sosmed orang + datanya — dijalankan sekali
# setelah deploy lewat `docker compose exec api node
# apps/api/dist/scripts/apply-person-socials.js`.
COPY --from=build /app/apps/api/src/db/person-socials.json apps/api/dist/db/person-socials.json
# v1.7.8: script bulk apply detail ala Fandom + datanya — dijalankan
# sekali setelah deploy lewat `docker compose exec api node
# apps/api/dist/scripts/apply-detail-backfill.js`.
COPY --from=build /app/apps/api/src/db/detail-backfill.json apps/api/dist/db/detail-backfill.json
# v1.8.1: script bulk apply klasifikasi komik + datanya — dijalankan
# sekali setelah deploy lewat `docker compose exec api node
# apps/api/dist/scripts/apply-comic-classification.js` (--dry-run dulu).
COPY --from=build /app/apps/api/src/db/comic-classification.json apps/api/dist/db/comic-classification.json
# v1.8.4: script tambah karya baru + datanya — dijalankan sekali
# setelah deploy lewat `docker compose exec api node
# apps/api/dist/scripts/apply-work-additions.js` (--dry-run dulu).
COPY --from=build /app/apps/api/src/db/work-additions.json apps/api/dist/db/work-additions.json
# v1.8.5: script bulk foto pemeran + sampul karya + datanya —
# dijalankan sekali setelah deploy lewat `docker compose exec api
# node apps/api/dist/scripts/apply-person-photos.js` dan
# `.../apply-cover-fill.js` (--dry-run dulu). Script-nya sendiri
# sudah ikut tersalin lewat COPY dist/scripts di atas (pola v1.7.3);
# yang wajib ditambahkan di sini hanya file JSON-nya, karena tsc
# tidak menyalin JSON (pelajaran ENOENT v1.8.4).
COPY --from=build /app/apps/api/src/db/person-photos.json apps/api/dist/db/person-photos.json
COPY --from=build /app/apps/api/src/db/cover-fill.json apps/api/dist/db/cover-fill.json
RUN mkdir -p /data/database /data/storage
EXPOSE 3001
CMD ["node", "apps/api/dist/index.js"]
