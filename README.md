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
