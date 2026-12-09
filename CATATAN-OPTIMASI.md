# Catatan Perubahan – Optimasi Dashboard Quality Control FA

## Perubahan pada versi ini

1. **Pagination tabel FTQ**
   - Tabel FTQ menampilkan maksimal 50 baris per halaman.
   - Tombol Sebelumnya/Berikutnya disediakan di bawah tabel.
   - Total jumlah data tetap ditampilkan.
   - Grafik, KPI, filter, ekspor Excel, dan data historis tetap menggunakan dataset lengkap yang sudah dimuat.
   - Pagination hanya membatasi jumlah elemen tabel yang dibuat di browser, sehingga DOM lebih ringan.

2. **Refresh otomatis FTQ dibuat lebih jarang**
   - FTQ: pemeriksaan refresh otomatis setiap 120 detik, dan halaman dianggap perlu refresh setelah 60 detik.
   - Modul SCAR, Red Tag, dan Rework mempertahankan pengaturan sebelumnya.
   - Tombol Refresh manual tetap tersedia.

3. **Tidak ada perubahan database**
   - Tidak ada tabel/kolom yang diubah atau dihapus.
   - Tidak ada SQL migrasi baru yang perlu dijalankan.
   - Tidak ada perubahan pada login, role, RLS, input FTQ, SCAR, Red Tag, atau Rework.

## Cara menjalankan secara lokal

1. Ekstrak ZIP.
2. Buka folder `fa-zara` di Visual Studio Code.
3. Pastikan `css/js/config.js` berisi Project URL dan publishable key Supabase milik project yang benar.
4. Jalankan `index.html` menggunakan Live Server.
5. Login seperti biasa, lalu buka Dashboard FTQ.
6. Periksa tabel FTQ: seharusnya maksimal 50 baris tampil pada satu halaman.

## Batas optimasi versi ini

Versi ini adalah optimasi awal yang sengaja dibuat minim risiko. Fungsi dashboard saat ini masih membutuhkan seluruh data FTQ untuk menghitung grafik, KPI, filter, detail, dan ekspor. Karena itu, proses pengambilan data historis dari Supabase masih dilakukan seperti sebelumnya.

Pagination mengurangi beban pembuatan tabel/DOM, dan interval refresh yang lebih jarang mengurangi pengambilan serta pemrosesan ulang data. Namun, jika jumlah histori sudah sangat besar, optimasi lanjutan perlu memindahkan agregasi grafik/KPI ke query atau database view Supabase dan mengambil tabel secara server-side. Perubahan lanjutan tersebut perlu diaudit per fitur agar angka grafik, KPI, filter, dan ekspor tetap sama.

## Pemeriksaan teknis

Seluruh file JavaScript pada project telah lolos pemeriksaan sintaks `node --check`. Ini bukan pengganti pengujian langsung terhadap akun, data, dan kebijakan RLS di project Supabase pengguna.
