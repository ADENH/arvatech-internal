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
docker run --rm --network drill --env-file "$EF" arvatech-backup rclone mkdir r2:backups

# 4. Backup (hasil: backups/arvatech-internal/<YYYY-MM-DD>.dump.age)
docker run --rm --network drill --env-file "$EF" -e BACKUP_AGE_RECIPIENT=$RECIP arvatech-backup backup.sh

# 5. Restore ke database kosong
MSYS_NO_PATHCONV=1 docker run --rm --network drill --env-file "$EF" -v "$KD:/keys:ro" \
  -e AGE_IDENTITY_FILE=/keys/age.key \
  -e TARGET_DATABASE_URL=postgres://app:drillpw@drill-dst:5432/arvatech \
  arvatech-backup restore.sh "$(date +%Y-%m-%d).dump.age"

# 6. Bandingkan jumlah baris (harus identik)
Q="select 'project',count(*) from project union all select 'termin',count(*) from termin
   union all select 'cash_in',count(*) from cash_in union all select 'cash_out',count(*) from cash_out
   union all select 'audit_log',count(*) from audit_log order by 1"
diff <(docker exec drill-src psql -U app -d arvatech -At -c "$Q") \
     <(docker exec drill-dst psql -U app -d arvatech -At -c "$Q") && echo IDENTIK

# 7. Bersihkan
docker rm -f drill-src drill-dst drill-s3
docker network rm drill
rm -rf /tmp/drillkeys /tmp/drill.env
```

Hasil terakhir: project 20, termin 60, cash_in 20, cash_out 40, audit_log 60 di sumber dan tujuan (identik).

Uji kegagalan: `BACKUP_AGE_RECIPIENT=notakey` atau password DB yang salah membuat `backup.sh` keluar dengan
kode 1 dan **tidak** menimpa backup yang sudah ada (upload memakai nama `.partial`, diganti nama hanya jika
sukses).
