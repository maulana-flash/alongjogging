# AlongJogging

Platform full-stack untuk rute joging, aktivitas, Album Kite, layanan pos, dan administrasi fasilitas Sungailiat. Backend memakai Express/MySQL; frontend React, Vite, Tailwind CSS, MapLibre GL, dan Recharts.

## Menjalankan di Laragon

1. Jalankan MySQL di Laragon. Dump final lengkap dan satu-satunya dump proyek adalah `database\alongjogging-final.sql`. Dari **Command Prompt** pada folder proyek, impor ke MySQL:

   ```cmd
   "C:\laragon\bin\mysql\mysql-8.4.3-winx64\bin\mysql.exe" -u root -p < database\alongjogging-final.sql
   ```

   Masukkan password MySQL saat diminta (untuk instalasi Laragon tanpa password, tekan Enter). Dump ini membuat/mengisi database `alongjogging` dengan 15 tabel dan sudah memuat seluruh migrasi final; **jangan jalankan file migrasi secara terpisah setelah impor**. Proses impor mengganti isi tabel dengan keadaan pada dump.
2. Dari folder project, salin `.env.example` menjadi `.env`, lalu sesuaikan kredensial MySQL dan isi `JWT_SECRET` dengan nilai acak yang panjang.
3. Jalankan `npm install`, kemudian `npm run dev`. Buka `http://localhost:5173`.

### Akun demo lokal

Semua akun demo memakai kata sandi `AlongDemo2026!`:

| Peran | Email | Username |
|---|---|---|
| Admin | `demo.admin@alongjogging.test` | `demo_admin` |
| Warga | `demo.warga@alongjogging.test` | `demo_warga` |
| Petugas Pos | `demo.petugas@alongjogging.test` | `demo_petugas` |

Akun ini hanya untuk pengujian lokal. Ganti kata sandi atau hapus akun demo sebelum aplikasi dipublikasikan. Dump mencakup data database lokal saat dibuat, termasuk akun, hash kata sandi, dan booking yang sudah ada; jangan bagikan atau publikasikan file dump tanpa meninjau datanya terlebih dahulu.

Untuk produksi, jalankan `npm run build`, atur `NODE_ENV=production` dan `JWT_SECRET`, lalu jalankan API dengan `npm start`. Sajikan hasil `dist/` melalui web server yang sama atau reverse proxy, serta batasi `CLIENT_ORIGIN` ke origin frontend yang tepat.

## Fitur

- Login terpisah admin dan pengguna; peran ADMIN, WARGA, dan ATTENDANT diperiksa oleh API.
- Admin dapat membuat, mengubah, dan menghapus rute (LINESTRING/checkpoint), zona (POLYGON), dan pos/fasilitas (POINT/status operasional), lewat koordinat manual maupun mode gambar/klik langsung pada peta.
- Peta rute/zona/fasilitas dengan mode standar, citra satelit, mode 3D (pitch, terrain, dan ekstrusi bangunan), klik pilihan zona/rute, penanda awal/akhir/checkpoint, filter rute, pemutar progres lintasan, dan profil elevasi dari Open-Meteo.
- Aktivitas gratis berisi riwayat, pace, target mingguan, dan quest yang harus dimulai sebelum progres dan klaim poin; rekaman GPS penuh hanya untuk member aktif/trial.
- Jika tabel `quests` kosong, API menambahkan tiga quest dasar ke tabel yang sama saat startup.
- Trial otomatis empat hari (dibatasi 3–5 hari konfigurasi) setelah sesi joging ketiga, snapshot kuota/diskon langganan, Album Kite, serta iklan banner dan sesekali pop-up untuk akun gratis.
- Booking pos memakai transaksi SQL, stok terkunci, urutan kuota → diskon → poin → pembayaran, QR 24 jam, refund saat batal/kedaluwarsa, dan alur check-in/tiket petugas.
- Admin mengatur paket, stok/harga dan foto opsional item per fasilitas, fasilitas spasial, akun Warga/Admin/Petugas, booking, serta moderasi Album Kite.

Lintasan sesi disimpan sebagai JSON di `user_activities.description`, karena skema yang tersedia tidak memiliki kolom track, durasi, jarak, atau pace khusus. Jarak rute yang kosong dihitung dari koordinat garis. Profil elevasi dan peta memakai layanan tile/elevasi eksternal, sehingga akses internet diperlukan untuk lapisan tersebut. Integrasi ini tidak mengirim rekaman GPS pengguna ke layanan elevasi.

Pembayaran QRIS/tunai pada versi ini mencatat metode yang dipilih, tetapi tidak menghubungkan payment gateway; konfirmasi pembayaran dilakukan di luar aplikasi.
