# Arvatech Admin — Dashboard Project, Keuangan & Infrastruktur — Design

Tanggal: 2026-12-01 · Ukuran: project (2 tahap) · Status: draf, menunggu persetujuan

> Aplikasi ini hidup di **repo baru** `arvatech-internal` (lokasi pengembangan: `D:\Repo\arvatech-internal`). Dokumen ini disalin ke `docs/superpowers/specs/` di repo itu pada Task 0 rencana implementasi.

## 1. Intent

Data Arvatech sekarang tersebar: project di Notion, keuangan di Google Sheets (baru mencatat uang masuk), dan inventaris server di halaman Notion hasil `collect7.py`. Pemilik (Ade) sulit melihat gambaran besar, dan **3 direksi lain** perlu melihat progress project serta kondisi keuangan sebagai dasar keputusan arah perusahaan.

Solusinya: satu aplikasi internal yang menjadi **satu-satunya tempat pencatatan** project, kontrak & termin, kas masuk/keluar, dan (tahap 2) infrastruktur — plus dashboard yang menjawab pertanyaan direksi tanpa harus bertanya ke Ade.

Pertanyaan yang harus langsung terjawab di layar pertama (dari Ade): **total nilai project, status project, cash flow, profit per bulan**. Ditambah: **piutang**, **project berjalan**, **maintenance**, **reminder perpanjangan (domain dll.)**, **biaya server per bulan & per klien**, **aplikasi apa di server mana dan milik siapa**, **aplikasi yang bermasalah**.

## 2. Goals

- G1. Satu sumber kebenaran: semua angka di dashboard berasal dari data yang dicatat di aplikasi ini.
- G2. Piutang dan termin telat dihitung otomatis dari nilai kontrak, jadwal termin, dan pembayaran yang dicatat.
- G3. Direksi (viewer) bisa membuka dashboard di laptop maupun HP dan memahami kondisi perusahaan dalam < 1 menit.
- G4. Ade (admin) bisa mengubah peran pengguna; editor bisa CRUD data.
- G5. Data keuangan & infrastruktur terlindungi: hanya akun terdaftar, tidak terbuka ke publik, ada jejak siapa mengubah apa, dan ada backup.
- G6. (Tahap 2) Biaya infrastruktur per bulan dan per klien terlihat; aplikasi bermasalah dan aset yang jatuh tempo terlihat dan diingatkan.

## 3. Non-goals

- Akuntansi formal: jurnal, neraca, laba rugi akrual, pajak (PPN/PPh), rekonsiliasi bank otomatis.
- Pembuatan invoice/kuitansi PDF dan pengiriman tagihan ke klien.
- Multi-mata uang (hanya Rupiah).
- Sinkronisasi berkelanjutan dengan Notion/Sheets — keduanya hanya diimpor **sekali**; setelah itu pencatatan angka hanya di aplikasi. (Notion boleh tetap dipakai untuk catatan kerja project, tanpa angka/status.)
- Mengelola server dari aplikasi (deploy, restart, SSH) — hanya mencatat dan memantau.
- Aplikasi mobile native, portal klien, payroll.

## 4. Anti-goals (gagal walau "jalan")

- Angka di dashboard berbeda dengan kenyataan karena data dobel atau tidak sinkron.
- Data keuangan/infrastruktur bisa diakses orang di luar 4 akun terdaftar, atau terindeks mesin pencari.
- Kredensial server (password, SSH key, token) tersimpan di aplikasi.
- Situs company profile (arvatech.id) ikut terdampak: jadi dinamis, menyimpan kredensial DB, atau jatuh karena bug admin.
- Mencatat data jadi lebih repot daripada Sheets sehingga Ade kembali ke Sheets.

## 5. Constraints

- Hosting: EasyPanel di **VPS 2** (43.157.230.86, 2 vCPU, 7,5 GB RAM, sudah menjalankan ±15 app). Aplikasi harus ringan.
- Domain: `admin.arvatech.id`, TLS lewat traefik EasyPanel.
- Database **baru** khusus aplikasi ini, tanpa port publik (hanya jaringan internal EasyPanel). `arvatech-db` yang ada (port 49212 terbuka publik) **tidak** dipakai.
- Pengguna: 1 admin (Ade) + 3 direksi (viewer, bisa dinaikkan jadi editor/admin). Total ±4 akun; desain tidak perlu skala besar.
- Bahasa UI: Indonesia. Mata uang: Rupiah. Zona waktu: Asia/Jakarta (semua pengelompokan per bulan memakai WIB).
- Stack mengikuti situs Arvatech: Next.js 16 + TypeScript + Tailwind, Node 24, Docker image `node:24-alpine`.

## 6. Approaches (dipertimbangkan)

- **A. Aplikasi Next.js terpisah di `admin.arvatech.id`** — **dipilih Ade.** Dashboard bisa dibentuk persis untuk direksi; stack sama dengan situs; ringan untuk VPS 2. Biaya: form, tabel, izin, dan grafik dibangun sendiri (8–12 tabel, masih wajar).
- B. Frappe (seperti GPM) — form, izin, audit, laporan, reminder sudah jadi; tetapi tampilan generik membatasi dashboard direksi dan butuh MariaDB + Redis + worker (±1,5–2 GB RAM tambahan) di VPS yang sudah ramai.
- C. Di dalam situs company profile (`/admin`) — ditolak: situs publik jadi menyimpan kredensial DB keuangan, kehilangan render statis + CSP statis yang baru diperketat, dan bug admin bisa menjatuhkan situs utama.

Keputusan sumber data (dipilih Ade): aplikasi punya database & form sendiri (bukan membaca Notion/Sheets), dan menjadi **satu-satunya** tempat pencatatan; data lama diimpor sekali.

## 7. Pengguna & hak akses (diputuskan Ade)

| Peran | Bisa |
|---|---|
| **Admin** | Semua yang editor bisa + kelola pengguna & peran + lihat audit log + lihat field teknis infrastruktur |
| **Editor** | Tambah/ubah/hapus data (project, kontrak, termin, kas, dan di tahap 2: server, aplikasi, domain, maintenance) |
| **Viewer** | Lihat dashboard dan daftar; tidak bisa mengubah apa pun; tidak melihat field teknis infrastruktur |

- Awal: Ade = admin, 3 direksi = viewer.
- Aturan: admin terakhir tidak bisa menurunkan perannya sendiri atau menonaktifkan diri.
- Perubahan peran berlaku segera (sesi lama ikut menyesuaikan pada request berikutnya).

## 8. Keputusan "bagaimana" yang sudah diambil

**Login** (diputuskan Ade): dua cara, tanpa password di aplikasi:
- **Akun Google** — 2FA mengikuti akun Google masing-masing.
- **Link masuk via email** ke email perusahaan (`@arvatech.id`, di-hosting DomaiNesia — bukan Google Workspace). Link sekali pakai, berlaku singkat.
- Hanya pengguna yang terdaftar & aktif yang bisa masuk, apa pun caranya. *Keputusan Claude:* setiap pengguna punya **email perusahaan** (wajib, tujuan link masuk) dan **email Google** (opsional, bila akun Google-nya berbeda, mis. Gmail pribadi); login Google diterima hanya bila emailnya cocok dengan salah satu dari keduanya.
- Konsekuensi: pengiriman email (SMTP) disiapkan sejak **tahap 1**, bukan tahap 2.
- **TOTP** (diminta Ade): kode 6 digit dari aplikasi authenticator (Google Authenticator, Authy, dll.) sebagai faktor kedua. *Keputusan Claude* soal detailnya:
  - Wajib untuk **semua** peran, dan berlaku untuk **kedua** cara masuk. Link email saja tidak cukup, karena siapa pun yang membobol mailbox bisa masuk.
  - Didaftarkan saat login pertama (scan QR); pengguna mendapat **10 kode cadangan** sekali pakai.
  - Admin bisa me-reset TOTP pengguna lain (tercatat di audit log). Ade sebagai admin terakhir memulihkan aksesnya lewat kode cadangan atau perintah CLI di server.
  - Rahasia TOTP disimpan terenkripsi di database.
  - Percobaan kode dibatasi: 5 gagal → jeda 15 menit.
  - Masuk tahap 1.

**Keamanan (dari anti-goals):**
- Otorisasi diperiksa di server untuk setiap aksi baca/tulis (bukan hanya menyembunyikan tombol).
- Validasi semua input di server.
- Seluruh situs `noindex` (meta + `X-Robots-Tag`), header keamanan, dan CSP ketat (aplikasi ini memang dinamis, jadi CSP ber-nonce cocok di sini).
- Audit log: setiap create/update/delete mencatat pengguna, waktu, entitas, nilai sebelum & sesudah.
- Backup database harian terenkripsi ke Cloudflare R2 (pola yang sudah dipakai untuk Wiyata), retensi minimal 30 hari, dan prosedur restore yang sudah dicoba sekali.
- Tidak ada field untuk kredensial server.

**Uang:** disimpan sebagai bilangan bulat Rupiah (tanpa desimal/float).

## 9. Model data (tahap 1)

- **Klien** — nama, catatan. Ada satu klien khusus **"Internal (Arvatech)"** untuk biaya/aplikasi milik sendiri.
- **Project** — klien, nama, **jenis** (`Proyek` / `Maintenance`), status, progress (0–100%), tanggal mulai, tanggal target selesai, nilai kontrak, skema pembayaran (`lunas di awal` / `DP + pelunasan` / `termin`), tautan Notion (opsional), catatan.
  - Status (usulan Claude, bisa diubah saat impor): **Prospek, Berjalan, Tertunda, Selesai, Batal**.
  - *Keputusan Claude:* kontrak maintenance adalah project berjenis `Maintenance`, sehingga termin **selalu** milik project dan piutang maintenance ikut terhitung dengan cara yang sama. Di tahap 1, termin maintenance diisi manual; tahap 2 menambah pembuatan termin berulang otomatis (lihat bagian 13) tanpa mengubah skema termin.
- **Termin** — milik satu project: urutan, label (mis. "DP 30%", "Termin 2", "Maintenance Jan 2027"), jumlah, tanggal jatuh tempo (wajib).
  - Skema `lunas di awal` = 1 termin; `DP + pelunasan` = 2 termin; `termin` = N termin. Jumlah total termin boleh berbeda dari nilai kontrak, tetapi form menampilkan peringatan selisihnya.
- **Kas masuk** — tanggal, jumlah, kategori, keterangan, project (opsional), termin (opsional). Satu termin boleh dibayar dalam beberapa kas masuk (cicilan).
- **Kas keluar** — tanggal, jumlah, kategori, keterangan, project (opsional). (Tahap 2: bisa dikaitkan ke server.)
- **Kategori** — daftar kategori kas masuk & keluar yang bisa dikelola admin. Bawaan keluar: Gaji, Server & Hosting, Domain, Tools/Langganan, Operasional, Pajak, Lain-lain. Bawaan masuk: Pembayaran Project, Maintenance, Lain-lain.
- **Pengguna** — nama, email perusahaan, email Google (opsional), peran, aktif.
- **Pengaturan keuangan** (admin):
  - **Data lengkap sejak** — tanggal mulai data kas masuk & keluar dianggap lengkap. Disepakati: **1 Januari 2026**.
  - **Saldo awal kas** pada tanggal itu — opsional. *Keputusan Claude:* bila diisi, dashboard menampilkan kartu **Saldo kas** (saldo awal + kas masuk − kas keluar sejak tanggal itu); bila kosong, kartu itu disembunyikan.
- **Audit log** — lihat bagian 8.

## 10. Perhitungan (definisi angka di dashboard)

Usulan Claude — basis **kas**, karena belum ada pembukuan akrual:

- **Cash flow per bulan** = total kas masuk vs total kas keluar pada bulan itu (WIB).
- **Profit per bulan** = kas masuk − kas keluar bulan itu. **Profit tahun berjalan** = jumlah profit bulan Jan s.d. bulan ini. Label di UI: "Profit (basis kas)".
- **Total nilai project (tahun X)** = jumlah nilai kontrak project berstatus selain *Prospek* dan *Batal* yang tanggal mulainya di tahun X. Nilai project *Prospek* ditampilkan terpisah sebagai "pipeline".
- **Status termin**: *lunas* bila total kas masuk yang dikaitkan ≥ jumlah termin; *sebagian* bila > 0; *belum*; *telat* bila jatuh tempo < hari ini dan belum lunas.
- **Sisa termin** = jumlah termin − kas masuk yang dikaitkan ke termin itu (minimum 0).
- *Keputusan Claude (setelah builder check)* — angka tagihan dipisah agar direksi tidak salah baca; hanya project berstatus Berjalan, Tertunda, atau Selesai yang dihitung:
  - **Piutang** = jumlah sisa termin yang jatuh temponya ≤ hari ini (sudah boleh ditagih, belum dibayar). Bagian yang jatuh temponya < hari ini ditampilkan sebagai **telat**, beserta daftar klien/project-nya.
  - **Akan ditagih** = jumlah sisa termin yang jatuh temponya > hari ini (sudah dikontrak, belum waktunya).
  - **Pipeline** = nilai kontrak project berstatus *Prospek* (belum dikontrak; tidak masuk piutang). Project *Batal* tidak dihitung di mana pun.
- **Kas masuk tanpa termin** tetap dihitung di cash flow/profit, tetapi tidak mengurangi piutang.
- **Bulan sebelum "Data lengkap sejak"** tampil di grafik dengan tanda "data belum lengkap" dan tidak ikut dalam profit tahun berjalan.

## 11. Layar (tahap 1)

1. **Dashboard** (semua peran) — pemilih tahun.
   - Kartu: Total nilai project · Project berjalan (x dari y) · Kas bersih bulan ini · Profit tahun berjalan · Piutang (dan yang telat) · Akan ditagih · Pipeline.
   - Grafik: cash flow per bulan (masuk vs keluar, 12 bulan) · profit per bulan.
   - Ringkasan status project + tabel project (nama, klien, nilai, status, progress, piutang).
   - Daftar termin telat & jatuh tempo 30 hari ke depan.
   - Harus terbaca baik di layar HP.
2. **Project** — daftar + filter status/klien; detail project dengan termin dan riwayat pembayarannya.
3. **Kas** — daftar kas masuk & keluar + filter bulan/kategori/project; form tambah cepat (target: mencatat satu transaksi < 30 detik).
   - **Kaitkan pembayaran** (editor/admin): daftar kas masuk yang belum dikaitkan ke termin, dengan pilihan project → termin per baris dan simpan sekaligus. Diperlukan karena uang masuk di Sheets **tidak** mencatat project-nya; sampai dikaitkan, project hasil impor tampak belum dibayar.
4. **Klien** — daftar & form.
5. **Pengaturan** (admin) — pengguna & peran, kategori, audit log.

Viewer melihat layar 1–4 dalam mode baca saja.

## 12. Impor awal (tahap 1)

- **Google Sheets (keuangan)** → ekspor CSV → impor sebagai kas masuk (dan kas keluar bila ada di sheet). Pemetaan kolom ditentukan saat implementasi bersama Ade (struktur kolom sheet belum dilihat). Impor menampilkan pratinjau + total per bulan sebelum disimpan, agar bisa dicocokkan dengan sheet. Baris di Sheets tidak menyebut project, jadi kas masuk hasil impor belum terkait ke termin — dikaitkan lewat layar **Kaitkan pembayaran**.
- **Kas keluar sejak 1 Jan 2026** yang belum tercatat diisi mundur oleh Ade (input manual atau CSV, mis. dari mutasi rekening).
- **Notion (project)** → ekspor CSV database project → impor sebagai project & klien. Nilai kontrak dan termin belum ada di mana pun, jadi diisi manual oleh Ade setelah impor.
- Impor bisa diulang (hapus-lalu-impor) selama aplikasi belum dinyatakan "mulai dipakai"; setelah itu fitur impor dinonaktifkan.

## 13. Tahap 2 — Infrastruktur, maintenance & reminder

- **Server** — label (A–M seperti inventaris), nama, provider, biaya per bulan, siklus tagihan, tanggal tagihan berikutnya, catatan. IP opsional dan hanya terlihat admin. Tanpa kredensial.
- **Aplikasi** — server, nama, URL, klien pemilik, project (opsional), status.
  - Daftar awal diimpor dari JSON hasil `collect7.py` (`inventaris_*.json`).
  - Status hidup/mati diambil dari Uptime Kuma yang sudah jalan di VPS 2.
- **Domain** — nama, klien, registrar, biaya perpanjangan, tanggal kedaluwarsa (diambil otomatis via RDAP, bisa ditimpa manual).
- **Kontrak maintenance** — klien, project/aplikasi, biaya per periode, siklus (bulanan/tahunan), mulai, berakhir. Jadwal tagihan berulang dibuat sebagai termin.
- **Biaya server per klien** = biaya server dibagi rata ke klien yang punya aplikasi di server itu (klien Internal ikut dihitung). Admin bisa menimpa bobot pembagian per server. Ini hanya alokasi; uang keluarnya tetap tercatat di Kas keluar (tidak dihitung dua kali).
- **Dashboard infrastruktur** — biaya server/bulan, biaya per klien, aplikasi bermasalah, jatuh tempo 30 hari (domain, tagihan server, kontrak maintenance).
- **Reminder** — email ringkasan mingguan ke admin berisi semua yang jatuh tempo ≤ 30 hari dan termin telat. WhatsApp tidak termasuk.

## 14. Kriteria sukses

- Di rapat direksi berikutnya setelah tahap 1 dipakai, direksi menjawab "berapa piutang kita dan siapa yang telat?" dari dashboard, tanpa bertanya ke Ade.
- Ade berhenti mencatat keuangan di Google Sheets.
- Total kas per bulan hasil impor sama dengan total di Google Sheets.

## 15. Diserahkan ke builder

- Pilihan library: ORM, auth (mis. Auth.js), komponen UI, grafik — dalam batas Next.js 16 + TypeScript + Postgres.
- Struktur folder, skema tabel detail, migrasi, cara menjalankan job terjadwal (backup, RDAP, email) di EasyPanel.
- Penyedia/akun SMTP untuk link masuk (tahap 1) dan reminder (tahap 2), mis. mailbox `noreply@arvatech.id` di DomaiNesia — pastikan SPF/DKIM agar tidak masuk spam.
- Tata letak detail tiap layar, mengikuti isi bagian 11.
