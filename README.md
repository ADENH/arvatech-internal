# Arvatech Internal

Dashboard internal proyek & keuangan (Next.js 16, Postgres). Semua perintah node/npm dijalankan lewat Docker.

## Dev

    cp .env.example .env          # opsional, untuk override lokal
    docker compose run --rm dev npm install   # pertama kali / saat dependensi berubah
    docker compose run --rm dev npm run db:migrate   # migrasi + data default (kategori, klien internal, pengaturan)
    docker compose up dev db mailpit

App: http://localhost:3000, Mailpit: http://localhost:8025.

Catatan: `DATABASE_URL` dan `TEST_DATABASE_URL` di `compose.yaml` menimpa nilai di `.env`.

## Test

    docker compose up -d db-test
    docker compose run --rm dev npm test
    docker compose run --rm dev npm run typecheck
