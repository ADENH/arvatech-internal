# Latihan backup dan restore (lokal)

Memverifikasi rantai `pg_dump | age | rclone` dan `restore.sh` tanpa menyentuh R2. Target S3 lokal memakai
`rclone serve s3` dari image backup itu sendiri (MinIO bisa dipakai dengan cara yang sama: arahkan
`RCLONE_CONFIG_R2_ENDPOINT` ke MinIO). Di produksi: `RCLONE_CONFIG_R2_PROVIDER=Cloudflare` dan
`RCLONE_CONFIG_R2_ENDPOINT=https://<account>.r2.cloudflarestorage.com`.

Kunci age untuk latihan dibuat sementara dan **tidak pernah di-commit**. Jalankan dari root repo (Git Bash;
awali perintah `docker run` yang memuat path dengan `MSYS_NO_PATHCONV=1`, dan beri `--env-file` path gaya
Windows lewat `cygpath -m`).

```bash
docker build -t arvatech-internal .
docker build -t arvatech-backup ops/backup
docker network create drill
mkdir -p /tmp/drillkeys

# 1. Dua Postgres 17: sumber (diisi data) dan tujuan (kosong)
for n in src dst; do
  docker run -d --name drill-$n --network drill -e POSTGRES_USER=app -e POSTGRES_PASSWORD=drillpw \
    -e POSTGRES_DB=arvatech postgres:17-alpine
done

# 2. Migrasi + data seed sintetis di sumber (client, category, project, termin, cash_in, cash_out, audit_log)
docker run --rm --network drill -e DATABASE_URL=postgres://app:drillpw@drill-src:5432/arvatech \
  arvatech-internal node dist/migrate.js
docker exec -i drill-src psql -U app -d arvatech -v ON_ERROR_STOP=1 < ops/backup/drill-seed.sql

# 3. Kunci age sementara + target S3 lokal
docker run --rm --entrypoint age-keygen arvatech-backup > /tmp/drillkeys/age.key 2> /tmp/drillkeys/age.pub.txt
RECIP=$(sed 's/.*: //' /tmp/drillkeys/age.pub.txt)
MSYS_NO_PATHCONV=1 docker run -d --name drill-s3 --network drill --entrypoint rclone arvatech-backup \
  serve s3 /data --addr :9000 --auth-key drillkey,drillsecret123
cat > /tmp/drill.env <<'ENV'
RCLONE_CONFIG_R2_TYPE=s3
RCLONE_CONFIG_R2_PROVIDER=Minio
RCLONE_CONFIG_R2_ACCESS_KEY_ID=drillkey
RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=drillsecret123
RCLONE_CONFIG_R2_ENDPOINT=http://drill-s3:9000
RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
R2_BUCKET=backups
DATABASE_URL=postgres://app:drillpw@drill-src:5432/arvatech
ENV
EF=$(cygpath -m /tmp/drill.env); KD=$(cygpath -m /tmp/drillkeys)
docker run --rm --network drill --env-file "$EF" -e RCLONE_CONFIG_R2_NO_CHECK_BUCKET=false arvatech-backup rclone mkdir r2:backups

# 4. Backup (hasil: backups/arvatech-internal/<YYYY-MM-DD>.dump.age)
docker run --rm --network drill --env-file "$EF" -e BACKUP_AGE_RECIPIENT=$RECIP arvatech-backup backup.sh

# 5. Restore ke database kosong yang baru dibuat. restore.sh menolak target = DATABASE_URL (sumber) dan
#    target yang sudah punya tabel; coba keduanya dulu (harus keluar kode 1 dengan "REFUSED").
RS() { MSYS_NO_PATHCONV=1 docker run --rm --network drill --env-file "$EF" -v "$KD:/keys:ro" \
  -e AGE_IDENTITY_FILE=/keys/age.key "$@" arvatech-backup restore.sh "$(date +%Y-%m-%d).dump.age"; }
RS -e TARGET_DATABASE_URL=postgres://app:drillpw@drill-src:5432/arvatech     # sama dengan DATABASE_URL: ditolak
RS -e DATABASE_URL=postgres://app:drillpw@drill-dst:5432/arvatech \
   -e TARGET_DATABASE_URL=postgres://app:drillpw@drill-src:5432/arvatech      # tidak kosong: ditolak
docker exec drill-dst psql -U app -d arvatech -c "create database drilldb"
RS -e TARGET_DATABASE_URL=postgres://app:drillpw@drill-dst:5432/drilldb       # berhasil

# 6. Bandingkan jumlah baris (harus identik)
Q="select 'project',count(*) from project union all select 'termin',count(*) from termin
   union all select 'cash_in',count(*) from cash_in union all select 'cash_out',count(*) from cash_out
   union all select 'audit_log',count(*) from audit_log order by 1"
diff <(docker exec drill-src psql -U app -d arvatech -At -c "$Q") \
     <(docker exec drill-dst psql -U app -d drilldb -At -c "$Q") && echo IDENTIK
docker exec drill-dst psql -U app -d arvatech -c "drop database drilldb"      # hapus database latihan

# 7. Retensi: unit test dengan daftar palsu (tanpa jaringan) + uji nyata
docker run --rm arvatech-backup retention-test.sh        # BACKUP_RETENTION=30 ditolak; dari 10 objek lama, 7 terbaru tetap
docker run --rm --network drill --env-file "$EF" -e BACKUP_AGE_RECIPIENT=$RECIP -e BACKUP_RETENTION=30 \
  arvatech-backup backup.sh                              # harus gagal sebelum melakukan apa pun, kode 1
docker run --rm --network drill --env-file "$EF" -e BACKUP_AGE_RECIPIENT=$RECIP arvatech-backup sh -c '
  for d in 01 02 03 04 05 06 07 08 09 10; do echo x | rclone rcat r2:backups/arvatech-internal/2026-10-$d.dump.age; done
  BACKUP_RETENTION=7d backup.sh; rclone lsf r2:backups/arvatech-internal'   # tersisa 2026-10-05..10 + hari ini

# 8. Heartbeat: listener HTTP kecil, backup harus memanggilnya hanya setelah sukses
docker run -d --name drill-hb --network drill alpine sh -c \
  'printf "HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n" | nc -l -p 8080 | head -n 1'
docker run --rm --network drill --env-file "$EF" -e BACKUP_AGE_RECIPIENT=$RECIP \
  -e BACKUP_HEARTBEAT_URL=http://drill-hb:8080/api/push/abc?status=up arvatech-backup sh -c 'backup.sh; healthcheck.sh; echo health=$?'
docker logs drill-hb                                     # GET /api/push/abc?status=up HTTP/1.1

# 9. Bersihkan
docker rm -f drill-src drill-dst drill-s3 drill-hb
docker network rm drill
rm -rf /tmp/drillkeys /tmp/drill.env
```

Hasil: project 20, termin 60, cash_in 20, cash_out 40, audit_log 60 di sumber dan tujuan (identik).

Uji kegagalan: `BACKUP_AGE_RECIPIENT=notakey` atau password DB yang salah membuat `backup.sh` keluar dengan
kode 1 dan **tidak** menimpa backup yang sudah ada (upload memakai nama `.partial`, diganti nama hanya jika
sukses). Heartbeat yang tidak terjangkau hanya mencetak WARNING; backup tetap sukses (kode 0).

Catatan: bucket pada `rclone serve s3` dibuat dengan `rclone mkdir` memakai
`-e RCLONE_CONFIG_R2_NO_CHECK_BUCKET=false`; untuk R2 sungguhan bucket dibuat di dashboard Cloudflare.
