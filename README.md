# Dashboard Quality Control (FTQ · SCAR · Red Tag)

Aplikasi web statis (HTML/CSS/JS) dengan data bersama di **Supabase**.

## Pengaturan awal (sekali saja)

1. Buat project di supabase.com.
2. **SQL Editor** → jalankan berurutan: `supabase/1-setup.sql`.
3. **Authentication → Users → Add user** (centang *Auto Confirm User*):
   `admin@qc-demo.com`, `operator@qc-demo.com`, `supervisor@qc-demo.com`.
4. **SQL Editor** → jalankan `supabase/2-roles.sql`.
5. (Opsional) jalankan `supabase/3-sample-data.sql` untuk data contoh.
6. **Settings → API Keys** → salin *Project URL* dan *Publishable key* ke `css/js/config.js`
   (`SUPABASE_URL`, `SUPABASE_KEY`). Jangan pernah memakai *secret key* di sini.

## Menjalankan di komputer

Di VS Code klik kanan `index.html` → **Open with Live Server**.

## Hak akses

| Role | Data Input | Dashboard | Excel |
|---|---|---|---|
| Admin, Input User | ya | ya | ya |
| Supervisor | tidak | ya | ya |
| Other | tidak | ya | tidak |

Pembatasan *input* dijaga di database (RLS). Pembatasan Excel hanya di tampilan.

## SCAR: Close Date
Close Date = kolom `due` yang sudah ada di tabel `scar` (sebelumnya berlabel Due Date). Tidak perlu SQL baru. Tampil di form input, tabel dashboard SCAR, dan kolom terakhir Excel.

## Red Tag: warna baris diperbarui
Baris Red Tag yang diperbarui (2 hari terakhir) berwarna **biru** bila diubah Engineering (edit / impor Excel) dan **ungu** bila diubah Admin. Jalankan `supabase/22-redtag-updated-by.sql` sekali agar pengubah tercatat (tanpa SQL ini, semua baris diperbarui tampil biru).

## Tabel dashboard
Kolom 1-8 tabel dibekukan (tidak ikut bergeser saat tabel digeser ke kanan). Pada layar sempit jumlah kolom beku otomatis dikurangi.

## Hapus Data (kosongkan tampilan) — semua menu dashboard
Tombol **Hapus Data** (role Engineering) hanya menyembunyikan baris yang sedang tampil sesuai filter; data di luar filter tetap tampil. Database tidak diubah. Daftar baris yang disembunyikan disimpan di browser per menu (FTQ, SCAR, Red Tag, Rework), jadi tetap berlaku saat pindah menu. Tombol **Tampilkan Data Lama** (di banner kuning dan di baris tombol filter) memunculkan kembali data yang tersembunyi **sesuai filter yang sedang aktif** (tanpa filter = semuanya); baris di luar filter tetap tersembunyi.

## Tampilkan dari File (FTQ, SCAR, Red Tag, Rework)
Tombol **📄 Tampilkan dari File** membaca file Excel yang dipilih lalu menampilkan HANYA data yang ada di file itu, diambil dari database (file tidak diupload ulang). Cara mencocokkan: SCAR = kolom *SCAR No.*; Rework = kolom *No. Doc*; FTQ dan Red Tag = format file yang sama dengan impor, dicocokkan lewat kolom yang dipakai pengecekan data ganda saat impor (FTQ: tanggal, model, family, PN, shift, problem, desc, area, qty; Red Tag: tanggal, part number, reason, qty). Baris yang tadinya disembunyikan oleh Hapus Data ikut dimunculkan. Tombol **Tampilkan Semua Data** di banner biru membatalkannya.

## Data Table: urutkan & data ganda
- **Red Tag**: pilihan *Urutkan* — Status Close dulu / Rework dulu / Belum rework dulu / Data ganda dulu, plus centang *Hanya data ganda*. Data ganda = **Part Number yang sama**. Pada *Data ganda dulu*, baris dengan Part Number yang sama dikelompokkan berdampingan dan diurut dari tanggal terbaru ke terlama (tanpa kolom tambahan).
- **FTQ**: pilihan *Urutkan* — Default atau Qty terbanyak dulu.

## Tema, menu, dan pengaturan
- **🌙 Gelap / ☀ Terang**: tombol ada di bar atas semua halaman dan di halaman login. Pilihan tersimpan di browser (`qc_theme`). File: `css/mode.css`, `css/js/theme.js`.
- **Menu transparan (kaca)**: halaman menu memakai latar foto + kartu kaca buram. Taruh foto pabrik di `assets/menu-bg.jpg` (tanpa file itu dipakai latar gradasi).
- **Menu ⋮ (titik tiga, kanan atas)**: Profil & hak akses, Input Data, Dashboard, Export / Import (sesuai role), Pengaturan, Logout.
- **Pengaturan**: tema, ukuran teks, dan tombol menampilkan kembali data yang disembunyikan lewat Hapus Data.

## FTQ: filter batas defect per hari
Kolom filter **Batas Defect / Hari / Model+Family** (dashboard FTQ): isi angka, mis. 5, lalu atur tanggal. Hanya kelompok *tanggal × Model Harness × Family* dengan total Qty defect ≤ angka itu yang tampil (kelompok yang lebih besar disembunyikan seluruhnya). Total dihitung dari seluruh data database. Kosong = tidak ada batas (dashboard seperti biasa). Banner biru menjelaskan filter aktif dan ada tombol **Matikan Batas**; Reset Filter juga mematikannya. Tombol Excel mengekspor baris yang sedang tampil.

## FTQ: grafik bisa diklik
Klik batang (Defect by Problem / Family), irisan atau legenda pie (Defect by Model, Position) untuk membuka **daftar kejadian** kategori itu saja (sesuai model / family / problem yang diklik), **urut dari Qty terbanyak**. Kartu Top 3 tetap membuka detail lengkap. Keterangan filter batas defect hanya berupa tanda panah kecil (›) di atas kartu KPI; klik panah untuk membuka keterangan dan tombol Matikan Batas.

## Catatan terbaru
- **Pemberitahuan tersembunyi**: banner "Tampilan dikosongkan", "Hanya menampilkan data dari file", dan keterangan batas defect semuanya disembunyikan di balik satu tanda panah kecil (›) di atas kartu KPI. Klik panah untuk membuka keterangan beserta tombolnya. Berlaku di semua menu dashboard.
- **Nama model/family disamakan**: penulisan beda spasi atau huruf besar-kecil dianggap sama ("VF8 NP" = "VF8NP", "Small" = "small"). Dihitung bersama di KPI, grafik, filter, dan tabel; yang tampil adalah penulisan paling sering dipakai. Hanya tampilan, isi database tidak diubah.
- **⬇ Excel + Grafik (FTQ)**: file .xlsx berisi sheet data dan sheet **Pareto** (gambar grafik Pareto + tabel angka untuk Model, Problem, Family sesuai filter aktif). Butuh internet (memuat ExcelJS dari cdnjs).
- Kolom **P/N Harness** di tabel FTQ dikecilkan.

## Pengaturan tampilan bersama (ikut Engineering) — jalankan `supabase/23-dashboard-view.sql`
Tombol **Hapus Data**, **Tampilkan Data Lama**, **Tampilkan dari File**, dan filter **Batas Defect / Hari** hanya bisa dipakai **Engineering**. Hasilnya disimpan di tabel `dashboard_view` dan otomatis dipakai semua role (Admin, Supervisor, Other) saat membuka atau me-refresh dashboard (maks. ±30 detik). Database data (ftq/scar/redtag/rework) tidak berubah. Tanpa menjalankan SQL 23, pengaturan hanya tersimpan di browser Engineering seperti sebelumnya.
Pemberitahuan (banner) disembunyikan di balik tanda panah untuk Engineering, Supervisor, dan Other; **Admin** melihat pemberitahuan tampil biasa. Reset Filter tidak menghapus pengaturan bersama.

## Filter Problem (semua menu dashboard)
Kolom filter **PROBLEM** ada di FTQ (Problem), SCAR (Problem Description), Red Tag (Reason), dan Rework (Jenis Masalah). Bila pilihannya ≤ 30 jenis tampil sebagai dropdown (cocok persis); bila lebih banyak berupa kotak ketik dengan saran (cocok bila mengandung teks, tekan Enter / pilih saran). Berlaku bersama filter lain (tahun, bulan, tanggal, model, family), ikut ke tabel, grafik, KPI, Excel, dan ikut menentukan data lama mana yang dimunculkan lewat **Tampilkan Data Lama**. **Reset Filter** menghapusnya.

## Data lama tidak muncul lagi setelah input
- Daftar baris yang disembunyikan (Hapus Data) kini disalin ke browser **semua role** setiap kali berhasil dibaca dari tabel `dashboard_view`. Jika tabel gagal dibaca sesaat (jaringan / refresh otomatis), dashboard memakai daftar terakhir itu, tidak menampilkan seluruh isi database.
- Pembacaan ulang otomatis tidak lagi menimpa perubahan Hapus Data yang sedang dikirim.
- Bila `supabase/23-dashboard-view.sql` belum dijalankan, Engineering mendapat peringatan bahwa Hapus Data hanya berlaku di browser itu (role/perangkat lain tetap melihat semua data). **Jalankan SQL 23 sekali** di Supabase agar berlaku untuk semua.
- Data baru (input manual, Input Defect, import) tidak pernah ikut tersembunyi, karena yang disembunyikan hanya baris yang sudah ada saat Hapus Data ditekan.

## ⬇ Excel per Problem + grafik Problem (semua menu)
- Tombol **⬇ Excel per Problem** (FTQ, SCAR, Red Tag, Rework; role yang boleh export) membuat satu file .xlsx: sheet data sesuai semua filter aktif (termasuk filter Problem), sheet **Grafik Problem** (gambar Pareto + tabel Problem / Jumlah Baris / Qty / % / Kumulatif %), lalu satu sheet per problem (25 terbesar). Butuh internet (ExcelJS dari cdnjs).
- Dashboard SCAR mendapat grafik batang **Total Scar by Problem** (mengikuti filter). Menu lain sudah punya grafik Problem / Reason / Jenis Masalah.

## Keterangan warna baris
Untuk semua role **kecuali Admin** (Engineering, Supervisor, Other), di bawah filter hanya keterangan **hijau** (data baru) yang tampil. Keterangan kartu total (oranye), baris biru (Engineering), dan baris ungu (Admin) disembunyikan di balik tanda panah › yang sama dengan pemberitahuan lain. Berlaku di semua menu dashboard. Admin melihat semua keterangan.

## Pindah data lama Others -> Wrong Cavity / Bent Terminal (FTQ)
Jalankan `supabase/25a-ftq-reklasifikasi-cek.sql` (hanya membaca) untuk melihat baris yang akan pindah, lalu `supabase/25b-ftq-reklasifikasi-jalankan.sql` untuk memindahkannya. Id dan kategori lama disimpan di tabel `ftq_problem_backup` sehingga bisa dikembalikan.

## Kategori baru FTQ: Reverse
Opsi **Reverse** (menampung reverse terminal, reverse fuse, dst.) ada di dropdown Problem. Untuk memindahkan data lama dari Others (dan menyeragamkan "Reverse Fuse" bila pernah dibuat): jalankan `supabase/26a-ftq-reverse-cek.sql` (pratinjau + Top problem 7 hari sebelum/sesudah), lalu `supabase/26b-ftq-reverse-jalankan.sql`.

`supabase/27-ftq-others-7hari-cek.sql` (opsional, hanya membaca) menampilkan isi kategori Others 7 hari terakhir untuk mencari kategori baru.

## FTQ: kategori Problem = pilihan dropdown
Di dashboard FTQ, kategori Problem hanya yang ada di dropdown input (Cross Wire, Damage, Orientation, Unseated, Missing, Others, Dimension, Bent Terminal, Wrong Cavity, Reverse, **Wrong**, **Broken**). Nilai lain (hasil impor / data lama) ditampilkan sebagai **Others**. Penyamaan nama: beda huruf/spasi ("cross wire" = "Cross Wire"), "Other" = "Others", semua "revers..." = "Reverse", dan nama panjang yang diawali kategori satu kata ("Missing Component" -> Missing, "Damage Connector" -> Damage, "Wrong Component" -> Wrong, "Broken Clip" -> Broken). Hanya tampilan; isi database tidak diubah. Fungsi: `canonProblem` di `css/js/dashboard.js`.
