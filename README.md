# Sanford Futsal

Proyek portofolio aplikasi reservasi lapangan futsal. Pelanggan bisa melihat jadwal dan memesan lapangan rumput sintetis atau matras, sementara pengelola bisa mengurus reservasi dari satu panel.

## Fitur

- **Pelanggan** bisa mengecek ketersediaan dalam WIB, memilih beberapa jam berurutan, dan memantau status dengan kode booking.
- **Pengelola** bisa melihat antrean booking lintas tanggal dan kalender harian, mengonfirmasi atau membatalkan reservasi, mencatat pembayaran, menutup slot, dan mengatur tarif serta jam buka.
- **Analitik** menampilkan tren booking, jam ramai, pemakaian tiap lapangan, dan pembayaran tercatat untuk periode 7 atau 30 hari.

## Catatan pengerjaan

Bagian utama proyek ini adalah menjaga agar satu lapangan pada jam yang sama hanya bisa dialokasikan sekali. Laravel menghitung harga dari tarif terbaru dan menyimpan reservasi beserta alokasi slot dalam satu transaksi. Indeks unik di MySQL mencegah dua reservasi menempati slot yang sama. Slot kembali tersedia jika reservasi dibatalkan atau konfirmasinya kedaluwarsa.

Halaman pelanggan dan panel admin menggunakan Next.js, React, dan TypeScript. Laravel menangani API, sesi admin, dan logika reservasi. Pelacakan publik memakai kode booking dan menampilkan status tanpa menyertakan nama atau nomor WhatsApp pemesan.

| Folder | Isi |
| --- | --- |
| `frontend/` | Halaman booking, pelacakan, panel admin, dan dasbor analitik |
| `backend/` | API Laravel, migrasi dan data awal MySQL, serta tes alur reservasi |

## Jalankan secara lokal

Siapkan Node.js 20.9 atau lebih baru, PHP 8.3 atau lebih baru dengan ekstensi `pdo_mysql`, Composer, dan MySQL. Buat database kosong bernama `booking_futsal`.

1. Klon repositori dan siapkan backend.

   ```sh
   git clone https://github.com/Ikhsanfadlie17/sanford-futsal.git
   cd sanford-futsal/backend
   composer install
   cp .env.example .env
   php artisan key:generate
   ```

2. Sesuaikan pengaturan `DB_*` di `backend/.env` dengan MySQL lokal. Jalankan migrasi, isi data awal lapangan, lalu buat akun admin dengan email sendiri. Perintah pembuatan akun akan meminta kata sandi minimal 12 karakter.

   ```sh
   php artisan migrate --seed
   php artisan futsal:admin admin@example.com
   php artisan serve --host=127.0.0.1 --port=8000
   ```

3. Di terminal kedua, dari folder `sanford-futsal`, jalankan frontend.

   ```sh
   cd frontend
   npm ci
   npm run dev -- --hostname 127.0.0.1
   ```

   Buka [halaman pelanggan](http://127.0.0.1:3000) atau [panel admin](http://127.0.0.1:3000/admin).

## Pengujian

Dari `backend/`, jalankan `php vendor/bin/phpunit` dengan ekstensi `pdo_sqlite` untuk menguji akses admin, perhitungan tarif, benturan jadwal, kedaluwarsa, dan pembatasan booking. Dari `frontend/`, jalankan `npm run lint` dan `npm run build`.
