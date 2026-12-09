# Catatan Perubahan – Dashboard Quality Control FA (Tahap 2)

## Perubahan yang diterapkan

1. FTQ: tombol ekspor diringkas menjadi satu kontrol dengan dropdown:
   - **Excel keseluruhan + grafik mingguan**: mengekspor seluruh histori FTQ (`fullRows`), tidak mengikuti filter dashboard, dalam satu worksheet. Tabel data berada di sisi kiri; ringkasan jumlah defect per minggu dan grafik mingguannya berada di sisi kanan/bawah pada worksheet yang sama.
   - **Excel per Problem (sesuai filter)**: mengekspor data yang sedang lolos filter dashboard, disertai grafik jumlah defect per minggu sesuai rentang data hasil filter dan sheet terpisah untuk problem.
2. Tombol/fitur **Excel + Grafik** dihapus dari antarmuka dan fungsi ekspor Pareto terpisah dihapus.
3. Grafik **Total Scar by Problem** di dashboard SCAR dihilangkan.
4. Tombol **Reset Filter** pada FTQ mengosongkan KPI, grafik, dan tabel menjadi nol/kosong. Saat pengguna mengubah filter, tampilan data aktif kembali.
5. Pengaturan filter batas defect (`maxDay`) disimpan lokal per role/perangkat. Pengaturan “Tampilkan dari File” juga tetap lokal pada sesi pengguna.
6. Daftar data yang dikosongkan melalui **Hapus Data** tetap disimpan pada `dashboard_view` bersama, sehingga status pengosongan dashboard dibagikan ke semua role. Data di tabel utama Supabase tidak dihapus.

## Yang perlu diuji

- Login sebagai Admin, Engineering, Supervisor, dan Other.
- Ubah filter tanggal/model/family di masing-masing role; pastikan tidak mengubah filter role lain.
- Engineering melakukan Hapus Data; pastikan tampilan yang dikosongkan terlihat sama di role lain.
- Reset Filter FTQ; pastikan KPI 0 dan tabel kosong. Ubah filter untuk memunculkan data lagi.
- Ekspor keseluruhan; pastikan seluruh data historis masuk dan grafik mingguan berada pada worksheet yang sama.
- Ekspor per Problem; pastikan hasil mengikuti filter aktif dan grafik mingguan hanya menjumlahkan data pada hasil filter.
- Periksa modul SCAR, Red Tag, dan Rework setelah perubahan.

## Catatan penting terkait optimasi RPC

SQL `24-ftq-performance.sql` tetap disertakan. Fungsi `ftq_dashboard_bundle` sudah dapat dieksekusi di Supabase berdasarkan pengujian pengguna. Namun, pada paket ini frontend **belum dialihkan sepenuhnya** untuk menggunakan RPC tersebut; `loadData('ftq')` masih mengambil seluruh baris dari Supabase. Karena itu paket ini menerapkan perubahan ekspor, reset, grafik, dan pembagian preferensi role, tetapi belum boleh dianggap menyelesaikan pengurangan transfer data FTQ. Integrasi RPC penuh memerlukan penyesuaian lanjutan untuk seluruh fitur tabel, filter, clear data, file Excel, detail grafik, dan ekspor.

Tidak ada perubahan yang menghapus tabel atau data historis.
