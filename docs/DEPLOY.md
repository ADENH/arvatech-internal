# Deploy ke EasyPanel (admin.arvatech.id)

Arsitektur: satu VPS dengan EasyPanel; tiga service dalam satu project: `db` (PostgreSQL 17), `app`
(Dockerfile repo ini), dan `backup` (image `ops/backup`). Database **tidak** membuka port ke publik.

## 1. PostgreSQL 17

1. Project baru, lalu *Create Service > Postgres*. Pakai image `postgres:17-alpine` (versi 17).
2. **Jangan** isi *Exposed Port* (biarkan kosong). Aplikasi dan backup menyambung lewat jaringan internal
   EasyPanel dengan host `<project>_db` (lihat *Internal Connection URL* di service).
3. Catat connection string internal: `postgres://USER:PASS@<project>_db:5432/DB`. Ini nilai `DATABASE_URL`.

## 2. Secret yang harus dibuat

```bash
openssl rand -base64 32   # BETTER_AUTH_SECRET
openssl rand -base64 32   # TOTP_ENC_KEY (32 byte, base64)
```

Simpan keduanya di password manager. Kehilangan atau mengganti `TOTP_ENC_KEY` membuat semua secret TOTP
tidak bisa didekripsi (semua pengguna harus mendaftar ulang TOTP).

## 3. Service aplikasi

1. *Create Service > App*, sumber: repo Git ini, build: **Dockerfile** (path `Dockerfile`).
2. Environment (semua wajib kecuali `SMTP_USER`/`SMTP_PASS`; bila ada yang kurang, aplikasi menolak start,
   mencetak nama variabel yang kurang, dan container berhenti):

| Variabel | Isi |
| --- | --- |
| `DATABASE_URL` | connection string internal dari langkah 1 |
| `BETTER_AUTH_SECRET` | hasil `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | `https://admin.arvatech.id` |
| `TOTP_ENC_KEY` | hasil `openssl rand -base64 32` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | dari langkah 5 |
| `SMTP_HOST`, `SMTP_PORT` | server SMTP mailbox (langkah 6), mis. port `587` |
| `SMTP_USER`, `SMTP_PASS` | akun SMTP `noreply@arvatech.id` |
| `SMTP_FROM` | `Arvatech Internal <noreply@arvatech.id>` |

   `NODE_ENV`, `PORT=3000`, dan `HOSTNAME=0.0.0.0` sudah ada di image.
3. Port aplikasi: `3000`. Setiap start container menjalankan `node dist/migrate.js` (migrasi otomatis)
   lalu `node server.js`; migrasi yang gagal membuat container berhenti.

## 4. Domain dan HTTPS

Di DomaiNesia buat record `A` untuk `admin` yang menunjuk ke IP VPS. Di EasyPanel: *Domains > Add*,
`admin.arvatech.id`, port `3000`, aktifkan HTTPS (Let's Encrypt otomatis). Cek `https://admin.arvatech.id/masuk`.

## 5. Google OAuth

Google Cloud Console > APIs & Services > Credentials > *OAuth client ID* (Web application).
Authorised redirect URI: `https://admin.arvatech.id/api/auth/callback/google`. Salin client ID dan secret
ke environment aplikasi, lalu redeploy.

## 6. Email (SMTP)

Buat mailbox `noreply@arvatech.id` di hosting DomaiNesia. Pastikan DNS domain punya:

- **SPF**: record TXT di `arvatech.id` yang mengizinkan server pengirim (ikuti nilai dari DomaiNesia).
- **DKIM**: aktifkan DKIM untuk domain di panel email DomaiNesia dan pasang record TXT yang diberikan.

Isi `SMTP_*` dengan kredensial mailbox itu.

## 7. Admin pertama

Setelah app berjalan, buka *Console* service app di EasyPanel:

```bash
node dist/user-add.js --email you@arvatech.id --name "Nama Anda" --role admin
```

Login pertama memakai Google (email harus sama), lalu atur TOTP.

**Pemulihan TOTP** (perangkat hilang dan kode cadangan habis), dari console yang sama:

```bash
node dist/user-reset-totp.js --email you@arvatech.id
```

## 8. Backup terenkripsi ke Cloudflare R2

1. Di Cloudflare buat bucket R2 (mis. `arvatech-backups`) dan API token S3 dengan hak *Object Read & Write*
   khusus bucket itu. Catat Account ID, Access Key ID, Secret Access Key.
2. Buat kunci age **di laptop Anda, bukan di server**, dan **di luar folder repo** (mis. di home directory),
   supaya private key tidak pernah ikut ter-commit atau masuk build context Docker:
   ```bash
   age-keygen -o ~/arvatech-backup.key   # di home, BUKAN di folder repo; mencetak "Public key: age1..."
   ```
   Simpan **file private key di password manager / offline**. Hanya public key (`age1...`) yang dipasang di
   server. Tanpa private key backup tidak bisa dibuka; bila private key ada di server, enkripsi tidak
   melindungi apa-apa.
3. *Create Service > App* bernama `backup`, build dari `ops/backup/Dockerfile` (build context `ops/backup`).
   Environment:

| Variabel | Isi |
| --- | --- |
| `DATABASE_URL` | connection string internal (sama seperti app) |
| `BACKUP_AGE_RECIPIENT` | public key `age1...` |
| `R2_BUCKET` | nama bucket |
| `RCLONE_CONFIG_R2_TYPE` | `s3` |
| `RCLONE_CONFIG_R2_PROVIDER` | `Cloudflare` |
| `RCLONE_CONFIG_R2_ACCESS_KEY_ID`, `RCLONE_CONFIG_R2_SECRET_ACCESS_KEY` | dari token R2 |
| `RCLONE_CONFIG_R2_ENDPOINT` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `RCLONE_CONFIG_R2_NO_CHECK_BUCKET` | `true` (token tanpa hak membuat bucket) |

4. Jadwal: container menjalankan `crond` bawaan dengan zona waktu `Asia/Jakarta`, sehingga `backup.sh`
   berjalan **setiap hari 02:00 WIB**; lognya tampil di *Logs* service. (Alternatif: ganti command menjadi
   `sleep infinity` dan pakai fitur *Cron* EasyPanel dengan command `backup.sh`.) Setelah deploy, uji sekali
   lewat console: `backup.sh`.
5. Objek disimpan di `r2:$R2_BUCKET/arvatech-internal/<YYYY-MM-DD>.dump.age`. Dump mengalir langsung
   `pg_dump | age | rclone` tanpa file plaintext di disk. Skrip keluar dengan kode non-nol bila ada langkah
   gagal dan tidak menimpa backup hari itu yang sudah ada (upload lewat nama `.partial`).
6. Retensi (`BACKUP_RETENTION`, default `30d`): format wajib `<angka>d` dan minimal `7d`; nilai lain
   (mis. `30` tanpa satuan) ditolak sebelum apa pun dijalankan. Hanya objek `<tanggal>.dump.age` yang
   lebih tua dari batas yang dihapus, objek yang baru diunggah tidak pernah dihapus, dan **7 backup terbaru
   selalu disimpan** berapa pun umurnya. Logika ini diuji dengan `retention-test.sh` (lihat `DRILL.md`).
7. **Peringatan kegagalan (wajib).** `crond` tidak memperhatikan kode keluar, jadi backup bisa gagal
   berbulan-bulan tanpa ada yang tahu. Dua lapis pengaman:
   - **Uptime Kuma (dead-man's switch).** Di Uptime Kuma (sudah berjalan di VPS yang sama): *Add New Monitor*,
     *Monitor Type* = **Push**, *Heartbeat Interval* = **93600** detik (26 jam), *Retries* = 0, pilih
     notifikasi (email/Telegram), simpan. Salin *Push URL* (bentuk
     `https://<kuma>/api/push/<token>?status=up&msg=OK&ping=`) ke environment service `backup` sebagai
     `BACKUP_HEARTBEAT_URL`. `backup.sh` memanggil URL itu hanya setelah backup **berhasil sepenuhnya**;
     bila backup berhenti, Kuma menandai *down* dan mengirim notifikasi. Gagal ping hanya dicatat di log,
     tidak menggagalkan backup.
   - **Healthcheck Docker.** Setiap sukses menulis `/tmp/last-success`; service `backup` ditandai
     *unhealthy* bila berkas itu tidak ada atau lebih tua dari 26 jam (container baru diberi masa tenggang
     26 jam sejak start).

## 9. Restore dan latihan bulanan

**Jadwalkan latihan restore setiap bulan** ke database **kosong yang baru dibuat**, lalu bandingkan
jumlah baris `project`, `termin`, `cash_in`, `cash_out`, `audit_log`. Prosedur lokal lengkap ada di
`ops/backup/DRILL.md`.

**PERINGATAN: jangan pernah mengarahkan `TARGET_DATABASE_URL` ke database produksi.** Restore memakai
`--clean` dan akan menimpa isinya. `restore.sh` menolak bila target sama dengan `DATABASE_URL` atau bila
target sudah punya tabel di schema `public` (kecuali `RESTORE_FORCE=1`, jangan dipakai untuk latihan), dan
mencetak host/database target sebelum mulai; tetap periksa sendiri sebelum menekan Enter.

Dari console service `backup` (env R2 sama; tempel private key ke file sementara dan hapus setelahnya):

```bash
# 1. buat database latihan yang kosong
psql "$DATABASE_URL" -c "CREATE DATABASE restore_drill"
# 2. restore ke database itu (ganti USER:PASS dan host sesuai DATABASE_URL, database = restore_drill)
cat > /tmp/age.key      # tempel private key, lalu Ctrl+D
AGE_IDENTITY_FILE=/tmp/age.key \
TARGET_DATABASE_URL=postgres://USER:PASS@<project>_db:5432/restore_drill \
  restore.sh 2026-12-01.dump.age
rm /tmp/age.key
# 3. bandingkan jumlah baris tabel (psql "$DATABASE_URL" vs psql ".../restore_drill"), lalu hapus
psql "$DATABASE_URL" -c "DROP DATABASE restore_drill"
```

Daftar objek: `rclone ls r2:$R2_BUCKET/arvatech-internal`. Untuk pemulihan bencana: deploy ulang database
dan app, buat database kosong, restore, arahkan `DATABASE_URL` app ke sana, lalu start app.
