/* dashboard.js — dipakai dashboard-ftq / scar / redtag.html (data dari Supabase) */
(function () {
  const user = requireLogin();
  if (!user) return;

  const mod = resolveModule();
  if (!mod) return;

  const cfg  = MODULES[mod];
  const perm = PERM[user.role];
  const app  = $('#app');
  const st   = {};          // state filter
  let all = [];             // semua data modul (diambil dari Supabase)
  let gcharts = [];
  const GCOLORS = ['#1fd1b5', '#3b82f6', '#e8892b', '#a855d8', '#22b573', '#e5c12a'];
  const sel = new Set();    // id baris yang dicentang untuk dihapus
  let rtLog = [], rtLogErr = null;   // riwayat update rework Red Tag (tabel redtag_log, lihat supabase/20-redtag-riwayat.sql)
  async function loadRtLog() {
    const out = [], size = 1000;
    for (let from = 0; ; from += size) {
      const { data, error } = await sb.from('redtag_log').select('*').order('at', { ascending: false }).range(from, from + size - 1);
      if (error) return { rows: [], error };
      out.push(...data);
      if (data.length < size) break;
    }
    return { rows: out, error: null };
  }
  let onlyKeys = null, onlyKeyFn = null, onlyInfo = null;   // tampilkan HANYA baris yang ada di file Excel yang dipilih (onlyInfo = {name, shown, missing})
  const ROLE_PREF_KEY = 'qc_dashboard_filterprefs_' + mod + '_' + user.role;
  try { const prefs = JSON.parse(localStorage.getItem(ROLE_PREF_KEY) || '{}'); if (prefs.maxDay) st.maxDay = String(prefs.maxDay); } catch (e) {}
  function saveRolePrefs() { try { localStorage.setItem(ROLE_PREF_KEY, JSON.stringify({ maxDay: +st.maxDay > 0 ? +st.maxDay : null })); } catch (e) {} }
  const normNo = v => String(v == null ? '' : v).trim().toUpperCase();
  let maxNoteOpen = false;   // keterangan filter batas defect: tertutup (hanya tanda panah) sampai panah diklik
  let tblSort = '', dupOnly = false;   // urutan & filter 'hanya data ganda' khusus Data Table
  let fullRows = [];        // seluruh data dari database (termasuk yang disembunyikan) — dipakai agar filter bisa memilih & memulihkan data lama
  // Pagination khusus tabel FTQ: data histori dan perhitungan grafik/KPI tetap lengkap.
  let ftqTablePage = 1;
  const FTQ_TABLE_PAGE_SIZE = 50;
  let cleared = false;      // true = tampilan sedang dikosongkan lewat tombol Hapus Data (database TIDAK disentuh)
  // id baris yang disembunyikan lewat Hapus Data. Disimpan di browser (per menu) supaya tetap berlaku saat pindah menu / muat ulang halaman.
  const HKEY = 'qc_hidden_' + mod;
  const loadHidden = () => { try { return new Set((JSON.parse(localStorage.getItem(HKEY)) || []).map(String)); } catch (e) { return new Set(); } };
  // Pengaturan tampilan (baris disembunyikan, batas defect, tampilkan dari file) disimpan di Supabase tabel dashboard_view
  // dan DIIKUTI SEMUA ROLE; hanya Engineering ('input') yang boleh mengubah. Bila tabel belum dibuat (SQL 23 belum dijalankan),
  // dipakai penyimpanan lokal di browser seperti sebelumnya.
  let viewShared = false, viewWarned = false, viewStamp = '', lastShareOk = true;
  let readWarned = false;   // peringatan gagal baca tampilan hanya sekali per halaman
  let viewRead = false;     // true = isi dashboard_view (termasuk tampilan file) sudah berhasil dibaca di halaman ini
  let fileDirty = false;    // true = Engineering sendiri baru mengubah tampilan file (upload / batalkan), jadi boleh menimpa data di database
  // Cadangan tampilan file Engineering di browser (localStorage), dipakai bila database gagal dibaca / disimpan saat restart.
  const OKEY = 'qc_onlyfile_' + mod;
  const readOnlyBackup = () => { try { return JSON.parse(localStorage.getItem(OKEY) || 'null'); } catch (e) { return null; } };
  function writeOnlyBackup() {
    try {
      if (onlyKeys && onlyKeys.size) localStorage.setItem(OKEY, JSON.stringify({ name: onlyInfo ? onlyInfo.name : 'file', missing: onlyInfo ? onlyInfo.missing : 0, at: (onlyInfo && onlyInfo.at) || '', synced: lastShareOk, keys: [...onlyKeys] }));
      else localStorage.removeItem(OKEY);
    } catch (e) { /* penyimpanan penuh: abaikan, database tetap jadi sumber utama */ }
  }
  async function applyOnlyBackup(b) {
    if (mod === 'ftq' || mod === 'rt') await waitImportApi();
    onlyKeys = new Set(b.keys.map(String)); onlyKeyFn = makeKeyFn();
    onlyInfo = { name: b.name || 'file', shown: 0, missing: +b.missing || 0, at: b.at || '' };
  }
  const isEng = () => user.role === 'input';
  // 'Tampilkan dari File' milik Engineering hanya jadi tampilan AWAL role lain. Begitu role lain mengubah filter, tampilan file dilepas
  // (hanya di browser itu, selama sesi) dan data mengikuti filter pilihannya sendiri. File baru dari Engineering berlaku lagi.
  const OFFKEY = 'qc_filters_off_' + mod;
  let fileSig = '';                                           // tanda file Engineering yang sedang aktif (nama + jumlah kunci)
  const isFileOff = () => { try { return !isEng() && !!fileSig && sessionStorage.getItem(OFFKEY) === fileSig; } catch (e) { return false; } };
  function liftFile() { if (!isEng() && onlyKeys && fileSig && !isFileOff()) { try { sessionStorage.setItem(OFFKEY, fileSig); } catch (e) {} } }
  const saveLocal = () => { try { hidden.size ? localStorage.setItem(HKEY, JSON.stringify([...hidden])) : localStorage.removeItem(HKEY); } catch (e) {} };
  function makeKeyFn() {   // api dicari saat dipanggil (excel-import.js dimuat setelah dashboard.js)
    if (mod === 'ftq') return r => { const api = window.FtqImportAPI; return api ? api.keyOf(r) : ''; };
    if (mod === 'rt') return r => { const api = window.FtqImportAPI; return api ? api.rtKey(r) : ''; };
    return r => normNo(r.no);
  }
  async function waitImportApi() { for (let i = 0; i < 50 && !window.FtqImportAPI; i++) await new Promise(res => setTimeout(res, 100)); }
  async function loadView() {
    if (!dbReady() || !sb) return;
    const { data, error } = await sb.from('dashboard_view').select('*').eq('module', mod).maybeSingle();
    if (error) {                                            // tabel belum ada / gagal dibaca -> pakai daftar terakhir yang diketahui (tidak memunculkan data lama)
      viewShared = false;
      if (!readWarned) { readWarned = true; toast('Pengaturan tampilan (tampilan dari file Engineering / data tersembunyi) GAGAL dibaca dari database: ' + (error.message || error) + '. Dashboard sementara menampilkan semua data. Pastikan supabase/23-dashboard-view.sql sudah dijalankan.', true); }
      if (isEng() && !onlyKeys) { const b = readOnlyBackup(); if (b && Array.isArray(b.keys) && b.keys.length) await applyOnlyBackup(b); }   // tampilan file tidak hilang walau database gagal dibaca
      return;
    }
    if (data && data.only_keys && (mod === 'ftq' || mod === 'rt')) await waitImportApi();   // kunci FTQ / Red Tag butuh modul impor Excel
    if (saving > 0) return;                                 // perubahan Hapus Data sedang dikirim: jangan menimpanya dengan salinan lama dari database
    viewShared = true; viewRead = true;
    hidden = new Set(((data && data.hidden) || []).map(String));
    saveLocal();                                            // simpan salinan di browser (semua role) sebagai cadangan bila koneksi/tabel gagal dibaca nanti
    hiddenCount = hidden.size; cleared = hidden.size > 0;
    // 'Tampilkan dari File' (only_keys) juga dibagikan: diatur Engineering, diikuti semua role & tetap aktif saat pindah menu.
    // Bentuk: { name, missing, keys: [...] }  (bentuk lama berupa array kunci saja tetap terbaca).
    const ok = data && data.only_keys;
    const keys = Array.isArray(ok) ? ok : (ok && Array.isArray(ok.keys) ? ok.keys : []);
    if (keys.length) {
      onlyKeys = new Set(keys.map(String)); onlyKeyFn = makeKeyFn();
      fileSig = ((ok && ok.name) || 'file') + ':' + keys.length + ':' + ((ok && ok.at) || '');
      onlyInfo = { name: (ok && ok.name) || 'file Engineering', shown: onlyInfo ? onlyInfo.shown : 0, missing: (ok && +ok.missing) || 0, at: (ok && ok.at) || '' };
      if (!isEng()) {   // file BARU dari Engineering: buang filter lama yang diingat browser ini supaya isi file langsung terlihat penuh
        const SEEN = 'qc_filters_seen_' + mod; let seen = ''; try { seen = sessionStorage.getItem(SEEN) || ''; } catch (e) {}
        if (seen !== fileSig) {
          Object.keys(st).forEach(k => { if (k !== 'maxDay') delete st[k]; }); tblSort = ''; dupOnly = false; rtDay = ''; ftqTablePage = 1;
          try { sessionStorage.setItem(SEEN, fileSig); sessionStorage.removeItem(OFFKEY); } catch (e) {}
        }
      }
    } else {
      const b = isEng() ? readOnlyBackup() : null;
      if (b && !b.synced && Array.isArray(b.keys) && b.keys.length) {   // upload Engineering yang dulu gagal tersimpan: pulihkan lalu kirim ulang ke database
        await applyOnlyBackup(b); fileDirty = true;
        saveHidden().catch(() => {});
      } else {
        if (b) { try { localStorage.removeItem(OKEY); } catch (e) {} }  // sudah pernah tersimpan lalu dibatalkan di tempat lain
        onlyKeys = null; onlyKeyFn = null; onlyInfo = null; fileSig = '';
      }
    }
    viewStamp = (data && data.updated_at) || '';
  }
  let saving = 0;
  async function saveHidden() {
    if (!isEng()) return;
    saveLocal();
    saving++;
    try { await saveShared(); } finally { saving--; }   // selalu dicoba (tidak bergantung pada hasil baca sebelumnya), supaya tidak hanya tersimpan di browser Engineering
  }
  async function saveShared() {
    const rec = { module: mod, hidden: [...hidden], max_day: null,
      updated_by: user.name, updated_at: new Date().toISOString() };
    // Tampilan file ikut ditulis hanya bila isinya sudah berhasil dibaca di halaman ini ATAU Engineering baru mengubahnya sendiri.
    // Kalau tidak, kolom only_keys dibiarkan (tidak ditimpa kosong) supaya file yang sudah tersimpan tidak hilang karena baca yang gagal.
    if (viewRead || fileDirty) rec.only_keys = onlyKeys && onlyKeys.size ? { name: onlyInfo ? onlyInfo.name : 'file', missing: onlyInfo ? onlyInfo.missing : 0, at: (onlyInfo && onlyInfo.at) || new Date().toISOString(), keys: [...onlyKeys] } : null;
    const { error } = await sb.from('dashboard_view').upsert(rec, { onConflict: 'module' });
    lastShareOk = !error;
    if (!error && rec.only_keys !== undefined) {   // verifikasi: baca ulang dari database, pastikan tampilan file benar-benar tersimpan (terlihat semua role)
      try {
        const chk = await sb.from('dashboard_view').select('only_keys').eq('module', mod).maybeSingle();
        const ok2 = chk.data && chk.data.only_keys, n = Array.isArray(ok2) ? ok2.length : (ok2 && ok2.keys ? ok2.keys.length : 0);
        if (chk.error || n !== (rec.only_keys ? rec.only_keys.keys.length : 0)) { lastShareOk = false; toast('Tampilan file tampak terkirim tetapi TIDAK terbaca kembali dari database (' + n + ' data tersimpan, seharusnya ' + (rec.only_keys ? rec.only_keys.keys.length : 0) + '). Role lain tidak akan melihatnya. ' + ((chk.error && chk.error.message) || ''), true); }
      } catch (e) { /* verifikasi gagal dijalankan: abaikan, hasil simpan di atas tetap berlaku */ }
    }
    if (!error) { viewShared = true; if (rec.only_keys !== undefined) fileDirty = false; }
    writeOnlyBackup();
    if (error && !viewWarned) { viewWarned = true; toast('Pengaturan tampilan gagal dibagikan ke role lain: ' + (error.message || error), true); }
    return lastShareOk;
  }
  let hidden = loadHidden();   // nilai awal dari browser; diganti data bersama dari database begitu tabel dashboard_view terbaca
  let hiddenCount = hidden.size;
  cleared = hidden.size > 0;
  let sig = '';             // "sidik jari" data terakhir, supaya auto-refresh tidak menggambar ulang bila tidak ada perubahan
  let lastLoad = 0;
  let rwAll = [], rwErr = null, rwDocs = [];   // catatan rework FTQ (tabel ftq_rework)

  // Gaya tambahan: tabel bisa digeser (atas-bawah & kiri-kanan) + dialog Clear Data
  const css = document.createElement('style');
  css.textContent = `
    .tbl-card .tbl-scroll{overflow:auto;max-height:min(70vh,620px);cursor:grab;overscroll-behavior:contain;scrollbar-width:thin}
    .tbl-card .tbl-scroll.dragging{cursor:grabbing;user-select:none}
    .tbl-card .tbl-scroll.dragging *{user-select:none}
    .ftq-pager{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 16px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
    .ftq-pager-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.ftq-pager-actions .btn{min-height:34px;padding:5px 12px}
    .tbl-card thead th{position:sticky;top:0;z-index:2}
    .tbl-card .head small{color:var(--muted);font-size:12px;font-weight:500}
    .filters .btnrow.wide{grid-column:1/-1;justify-content:flex-end;flex-wrap:wrap}
    .filters .btnrow.wide .btn,.filters .btnrow.wide #f-clear{flex:0 0 auto;white-space:nowrap;padding:0 18px;min-height:40px}
    .tbl-card .head{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
    .tbl-card .head .btn{margin-left:auto;padding:6px 14px}
    .bar-row.click{cursor:pointer;border-radius:6px}.bar-row.click:hover{background:var(--soft)}
    .pie-legend div[data-ck]{cursor:pointer;border-radius:5px}.pie-legend div[data-ck]:hover{background:var(--soft)}
    .mx-wrap{display:flex;align-items:flex-start;gap:8px;margin-bottom:10px}.mx-wrap .mx-list{flex:1}.mx-wrap .clear-banner{margin:0 0 8px}
    .mx-arrow{all:unset;cursor:pointer;width:22px;height:22px;display:flex;align-items:center;justify-content:center;border-radius:6px;font-size:17px;line-height:1;color:var(--muted);opacity:.35;flex:none}
    .mx-arrow:hover{opacity:.85}
    .clear-banner{background:#FFF6D6;border:1px solid #F0D27A;color:#7A5A00;border-radius:10px;padding:12px 18px;margin-bottom:18px;font-size:13px}
    .cd-overlay{position:fixed;inset:0;background:rgba(31,41,55,.45);z-index:60;display:flex;align-items:center;justify-content:center;padding:16px}
    .cd-box{width:min(460px,100%);background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:26px 28px;box-shadow:0 12px 32px rgba(17,24,39,.18)}
    .cd-box h3{font-size:18px;margin-bottom:14px}
    .cd-box dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin-bottom:16px;font-size:14px}
    .cd-box dt{color:var(--muted)} .cd-box dd{font-weight:700}
    .cd-warn{background:#FFF6D6;border:1px solid #F0D27A;color:#7A5A00;border-radius:8px;padding:11px 14px;font-size:13px;line-height:1.5;margin-bottom:18px}
    .cd-actions{display:flex;gap:10px;justify-content:flex-end}
    .cd-opt{display:flex;gap:12px;align-items:flex-start;border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin-bottom:10px;cursor:pointer;font-size:13.5px;line-height:1.45}
    .cd-opt:hover{border-color:var(--accent)}.cd-opt input{margin-top:3px}.cd-opt b{display:block;margin-bottom:2px}
    .cd-opt small{color:var(--muted);font-size:12.5px}
    .cd-opt.sel{border-color:var(--accent);background:var(--soft)}
    /* daftar panjang: bisa di-scroll & di-drag */
    .dscroll{overflow:auto;cursor:grab;overscroll-behavior:contain;scrollbar-width:thin}
    .dscroll.dragging{cursor:grabbing;user-select:none}
    .bars-scroll{max-height:250px;overflow-y:auto;padding-right:8px}
    .chart .hint{font-size:11px;color:var(--muted);margin:-8px 0 10px;font-weight:500;text-transform:none;letter-spacing:0}
    .pie-wrap{display:flex;gap:10px;align-items:center}.pie-wrap.col{flex-direction:column;align-items:stretch}
    .pie-wrap .gbox{flex:1 1 55%;min-width:0;height:230px}.pie-wrap.col .gbox{height:170px;flex:none}
    .pie-legend{flex:1 1 45%;max-height:230px;font-size:12px}.pie-wrap.col .pie-legend{max-height:76px}
    .pie-legend div{display:flex;gap:8px;align-items:center;padding:3px 4px;white-space:nowrap}
    .pie-legend i{width:10px;height:10px;border-radius:2px;flex:none}.pie-legend b{margin-left:auto;padding-left:8px}
    /* Top 3 */
    .t3-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
    .t3-card{all:unset;box-sizing:border-box;cursor:pointer;display:block;background:#FFFBF5;border:1px solid var(--line);border-radius:12px;padding:18px 20px;transition:.15s}
    .t3-card:hover,.t3-card:focus-visible{border-color:var(--accent);transform:translateY(-2px)}
    .t3-card .rk{display:inline-block;font-size:11px;font-weight:700;letter-spacing:1px;padding:3px 9px;border-radius:20px;background:var(--soft);color:var(--accent-d)}
    .t3-card .nm{font-size:18px;font-weight:700;margin:10px 0 2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .t3-card .q{font-size:30px;font-weight:800;line-height:1.1}.t3-card .q small{font-size:12px;color:var(--muted);font-weight:500;margin-left:6px}
    .t3-card .tr{height:7px;background:#eceff3;border-radius:4px;overflow:hidden;margin:12px 0 6px}.t3-card .tr div{height:100%;border-radius:4px}
    .t3-card .go{font-size:12px;color:var(--accent)}
    .t3-oth{margin-top:14px;font-size:12.5px;color:var(--muted);cursor:pointer;padding:8px 12px;border:1px dashed var(--line);border-radius:8px}.t3-oth:hover{border-color:var(--accent);color:var(--text)}.t3-oth b{color:var(--text)}
    .dt-box{width:min(980px,100%);max-height:92vh;overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:24px 28px}
    .rw-btn{border:1px solid var(--line);border-radius:20px;padding:3px 11px;font-size:12px;font-weight:700;white-space:nowrap;background:#fff}
    .rw-btn.rw-none{background:#FEE2E2;color:#991B1B;border-color:#FCA5A5}
    .rw-btn.rw-part{background:#FEF3C7;color:#92400E;border-color:#FCD34D}
    .rw-btn.rw-done{background:#DCFCE7;color:#166534;border-color:#86EFAC}
    .rw-btn:hover{filter:brightness(.96);box-shadow:0 1px 4px rgba(0,0,0,.15)}
    .rw-box{width:min(820px,100%);max-height:92vh;overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:24px 28px}
    .rw-info{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px 18px;margin:14px 0;font-size:13px}
    .rw-info span{display:block;color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.04em}
    .rw-info b{font-size:14px}
    .rw-prog{height:12px;background:#eceff3;border-radius:8px;overflow:hidden;margin:6px 0 4px}
    .rw-prog>div{height:100%;background:#16A34A}
    .rw-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-top:10px;align-items:end}
    .rw-form label{font-size:12px;font-weight:600;color:var(--muted);display:flex;flex-direction:column;gap:5px}
    .rw-form input{height:38px;border:1px solid var(--line);border-radius:8px;padding:0 10px;font-size:14px;width:100%}
    .rw-sec{border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-top:14px}
    .rw-sec h4{margin:0 0 8px;font-size:14px}
    .dt-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:14px 0 18px}
    .dt-stats div{background:#FFFBF5;border:1px solid var(--line);border-radius:10px;padding:12px 14px}
    .dt-stats b{display:block;font-size:22px}.dt-stats span{font-size:11px;color:var(--muted);letter-spacing:.8px;text-transform:uppercase}
    .dt-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:18px}
    .dt-grid .chart{padding:16px 18px;min-height:0}
    .dt-tbl{max-height:260px}
    @media(max-width:900px){.t3-grid,.dt-grid,.dt-stats{grid-template-columns:1fr 1fr}}
    @media(max-width:560px){.t3-grid,.dt-grid,.dt-stats{grid-template-columns:1fr}}
    .f-dates{grid-column:1/-1;display:flex;gap:16px;align-items:end;flex-wrap:wrap;border-top:1px dashed var(--line);padding-top:14px}
    .f-dates>div:not(.f-quick){min-width:190px}.f-quick{display:flex;gap:8px;flex-wrap:wrap}
    /* Red Tag: terbaru per hari + status rework */
    .kpi.click{cursor:pointer;transition:box-shadow .15s,transform .15s}.kpi.click:hover{box-shadow:0 4px 14px rgba(205,121,37,.25);transform:translateY(-1px)}
    .rt-latest th{white-space:normal;line-height:1.25;vertical-align:bottom}
    /* Red Tag: kolom NO, Versigent Part Number, Qty (Pcs), Reason, Remarks, Qty Rework dikecilkan (teks turun ke baris bawah) */
    .tbl-rt th,.rt-sec th,.rt-dsec th{white-space:normal;line-height:1.2;vertical-align:bottom}
    .tbl-rt .c-_no,.tbl-rt .c-no,.rt-sec .c-_no,.rt-sec .c-no,.rt-dsec .c-no{width:42px;min-width:42px;max-width:50px;padding-left:8px;padding-right:6px;font-size:12.5px}
    .tbl-rt .c-aptivpn,.rt-sec .c-aptivpn,.rt-dsec .c-aptivpn{width:90px;min-width:90px;max-width:104px;padding-left:6px;padding-right:6px;font-size:12px;white-space:normal;overflow-wrap:break-word}
    .tbl-rt .c-harness,.rt-sec .c-harness,.rt-dsec .c-harness{width:104px;min-width:96px;max-width:124px;padding-left:6px;padding-right:6px;font-size:12px;white-space:normal;overflow-wrap:break-word;line-height:1.35}
    .tbl-rt .c-qty,.rt-sec .c-qty,.rt-dsec .c-qty,.tbl-rt .c-qtyrework,.rt-sec .c-qtyrework,.rt-dsec .c-qtyrework{width:64px;min-width:64px;max-width:74px;padding-left:6px;padding-right:6px;font-size:12.5px}
    .tbl-rt .c-reason,.rt-sec .c-reason,.rt-dsec .c-reason{width:150px;min-width:140px;max-width:180px;padding-left:8px;padding-right:8px;font-size:12.5px;white-space:normal;overflow-wrap:break-word;line-height:1.4}
    .tbl-rt .c-remarks,.rt-sec .c-remarks,.rt-dsec .c-remarks{width:140px;min-width:130px;max-width:170px;padding-left:8px;padding-right:8px;font-size:12.5px;white-space:normal;overflow-wrap:break-word;line-height:1.4}
    .tbl-rt td,.rt-sec td,.rt-dsec td{vertical-align:middle}
    .tsort{display:flex;align-items:center;gap:8px 16px;flex-wrap:wrap;font-size:13px;font-weight:500;color:var(--muted)}
    .tsort select{height:34px;padding:4px 10px;border:1px solid var(--line);border-radius:8px;font:inherit;color:var(--ink,#1f2937);background:#fff}
    .tsort label{display:flex;align-items:center;gap:6px;white-space:nowrap}
    .tsort .tdupinfo{color:#B42318;font-weight:600;white-space:nowrap}
    .dup-badge{display:inline-block;background:#FDECEC;color:#B42318;border:1px solid #F5C2C0;border-radius:999px;padding:1px 8px;font-size:11.5px;font-weight:700;white-space:nowrap}
    /* SCAR: kolom Harness, P/N, Problem Description, Detail Root Cause, Action Plan dikecilkan */
    .tbl-scar th{white-space:normal;line-height:1.2;vertical-align:bottom;padding-left:8px;padding-right:8px}
    .tbl-scar td{padding-left:8px;padding-right:8px;font-size:13px}
    .tbl-scar .c-harness,.tbl-scar .c-pn{width:92px;min-width:92px;max-width:104px;white-space:normal;overflow-wrap:break-word}
    .tbl-scar .c-desc,.tbl-scar .c-root,.tbl-scar .c-action{width:140px;min-width:140px;max-width:160px;white-space:normal;overflow-wrap:break-word}
    /* Kolom 1-8 dibekukan: tetap terlihat saat tabel digeser ke kanan (diatur freezeCols) */
    .tbl-scroll th.frz{position:sticky;z-index:4}
    .tbl-scroll td.frz{position:sticky;z-index:1;background:#fff}
    .tbl-scroll tr:hover td.frz{background:#fffaf3}
    .tbl-scroll tr.row-new td.frz{background:#E8F6EC}.tbl-scroll tr.row-new:hover td.frz{background:#DDF1E3}
    .tbl-scroll tr.row-upd td.frz{background:#E6F1FC}.tbl-scroll tr.row-upd:hover td.frz{background:#D8E9FA}
    .tbl-scroll tr.row-upd-adm td.frz{background:#F1E8FB}.tbl-scroll tr.row-upd-adm:hover td.frz{background:#E7DAF7}
    .tbl-scroll .frz-last{box-shadow:3px 0 5px -2px rgba(17,24,39,.28)}
    tr.row-upd.row-upd-adm td{background:#F1E8FB}tr.row-upd.row-upd-adm:hover td{background:#E7DAF7}tr.row-upd.row-upd-adm td:first-child{box-shadow:inset 4px 0 0 #8B5CF6}
    .new-note.adm-note{background:#F1E8FB;border-color:#D9C5F3;color:#5B2FA8}.new-note.adm-note i{background:#8B5CF6}
    /* FTQ: kolom diperkecil (teks panjang turun ke baris bawah) supaya kolom awal terlihat tanpa menggeser */
    .tbl-ftq th{white-space:normal;line-height:1.2;vertical-align:bottom;padding-left:6px;padding-right:6px}
    .tbl-ftq td{padding-left:6px;padding-right:6px;font-size:13px}
    .tbl-ftq .c-date{width:84px;max-width:84px}.tbl-ftq .c-model{width:70px;max-width:78px;white-space:normal}.tbl-ftq .c-serial{min-width:92px;max-width:100px;white-space:normal;word-break:break-all}
    .tbl-ftq .c-posisi{min-width:66px}.tbl-ftq .c-subfamily{width:84px;max-width:96px;white-space:normal}.tbl-ftq .c-qty{width:52px;max-width:56px}
    .tbl-ftq .c-area{min-width:84px;max-width:110px;white-space:normal}.tbl-ftq .c-problem{width:80px;max-width:92px;white-space:normal}
    .tbl-ftq .c-desc{min-width:104px;max-width:150px;white-space:normal}.tbl-ftq .c-root,.tbl-ftq .c-action{min-width:92px;max-width:120px;white-space:normal}.tbl-ftq .c-family{width:64px;max-width:72px;white-space:normal}.tbl-ftq .c-shift{width:60px;max-width:64px}.tbl-ftq .c-pn{width:92px;min-width:92px;max-width:108px;white-space:normal;overflow-wrap:break-word;font-size:12.5px}
    /* Rework: Content Rework dibatasi lebarnya (teks turun ke bawah) supaya Project & Family langsung terlihat */
    .tbl-rw th{white-space:normal;line-height:1.2;vertical-align:bottom}
    .tbl-rw .c-no{width:96px;max-width:110px;white-space:normal;word-break:break-all}.tbl-rw .c-date{width:90px;max-width:96px}
    .tbl-rw .c-content{min-width:200px;max-width:380px;white-space:normal}.tbl-rw .c-project{width:90px;max-width:110px;white-space:normal}.tbl-rw .c-family{width:80px;max-width:100px;white-space:normal}
    tr.row-upd td{background:#E6F1FC}tr.row-upd:hover td{background:#D8E9FA}tr.row-upd td:first-child{box-shadow:inset 4px 0 0 #2F7FD6}
    .new-note.upd-note{background:#E6F1FC;border-color:#BCD8F5;color:#1F5FA8}.new-note.upd-note i{background:#2F7FD6}
    tr.row-new td{background:#E8F6EC}tr.row-new:hover td{background:#DDF1E3}
    tr.row-new td:first-child{box-shadow:inset 4px 0 0 #2E9E55}
    .new-note{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:#1F7A40;background:#E8F6EC;border:1px solid #BFE3CB;border-radius:20px;padding:4px 12px;margin:0 0 12px}
    .new-note i{width:10px;height:10px;border-radius:3px;background:#2E9E55;display:inline-block}
    .rt-sec{margin-bottom:24px}
    .rt-bar{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
    .rt-bar select.inp{width:auto;min-width:250px}
    .rt-days{display:flex;gap:8px;flex-wrap:wrap}
    .rt-day{all:unset;box-sizing:border-box;cursor:pointer;font-size:12.5px;padding:6px 12px;border-radius:20px;background:#fff;border:1px solid var(--line);color:var(--text)}
    .rt-day:hover{border-color:var(--accent)}
    .rt-day.on{background:var(--soft);border-color:var(--accent);color:var(--accent-d);font-weight:700}
    .rt-day small{color:var(--muted);margin-left:4px}
    .rt-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:18px}
    .rt-stat{border:1px solid var(--line);border-radius:12px;padding:16px 20px;background:#fff;box-shadow:0 1px 3px rgba(17,24,39,.07);border-left:6px solid}
    .rt-stat.close{border-left-color:#7BD389;background:#F3FBF5}.rt-stat.rework{border-left-color:#5BB8F0;background:#F1F8FE}.rt-stat.open{border-left-color:#FFC15E;background:#FFF9EE}
    button.rt-stat{appearance:none;font:inherit;color:inherit;text-align:left;width:100%;box-sizing:border-box;display:block;cursor:pointer;border-left-width:6px;transition:.15s}
    button.rt-stat.close{border-left-color:#7BD389}button.rt-stat.rework{border-left-color:#5BB8F0}button.rt-stat.open{border-left-color:#FFC15E}
    button.rt-stat:hover,button.rt-stat:focus-visible{transform:translateY(-2px);box-shadow:0 4px 12px rgba(17,24,39,.12)}
    .rt-stat .go{font-size:12px;color:var(--accent-d);margin-top:8px}
    .rt-dsec{border:1px solid var(--line);border-radius:12px;margin-bottom:16px;overflow:hidden}.rt-dsec.hl{border-color:var(--accent);box-shadow:0 0 0 2px var(--soft)}
    .rt-dsec .head{padding:14px 18px;font-weight:700;display:flex;gap:10px;align-items:center;flex-wrap:wrap}.rt-dsec .head small{color:var(--muted);font-weight:500}
    .rt-stat h5{font-size:12px;letter-spacing:.9px;text-transform:uppercase;color:var(--muted);margin-bottom:8px}
    .rt-stat .big{font-size:28px;font-weight:800;line-height:1}.rt-stat .big small{font-size:12px;font-weight:500;color:var(--muted);margin-left:6px}
    .rt-stat .sub2{display:flex;gap:18px;margin-top:10px;font-size:13px;color:var(--muted)}.rt-stat .sub2 b{color:var(--text)}
    @media(max-width:700px){.rt-stats{grid-template-columns:1fr}}
    /* Board SCAR */
    .board .b-row{display:grid;gap:16px;margin-bottom:16px}
    .board .b1{grid-template-columns:1.5fr 1.2fr 1.2fr .8fr;grid-template-rows:400px}.board .b2{grid-template-columns:1fr 1.25fr 1fr 1fr}
    .board .chart{padding:16px 18px;min-height:0;min-width:0}.board .chart h4{text-align:center;margin-bottom:10px}
    .board .b4{grid-template-columns:1fr}.board .b3{grid-template-columns:1.6fr 1fr}.board .b3 .chart{min-height:0}
    .board .gbox{height:328px}.board .b2 .gbox{height:250px}.board .b3 .gbox{height:250px}
    .cs-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.cs{background:#F8FAFC;border:1px solid var(--line);border-radius:10px;padding:10px 12px;min-width:0}
    .cs b{display:block;font-size:22px;line-height:1.2}.cs span{font-size:12px;color:var(--muted)}.cs.ok{background:#F3FBF5;border-color:#bfe8c8}.cs.wide{grid-column:1/-1}.cs.wide b{font-size:15px;font-weight:600}.cs.click{cursor:pointer;text-align:left;font:inherit;color:inherit;width:100%;transition:border-color .15s,box-shadow .15s}.cs.click:hover,.cs.click:focus-visible{border-color:var(--accent);box-shadow:0 2px 8px rgba(17,24,39,.10);outline:none}.cs .cy{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px}.cs .cy .chip b{display:inline;font-size:inherit;font-weight:800}
    .board .pie-wrap .gbox{height:328px}.board .pie-wrap .pie-legend{max-height:328px}.board .pie-wrap.col .gbox{height:170px}
    .b-slicers{display:flex;flex-direction:column;gap:10px;height:400px;min-height:0}
    .slicer{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px 12px}
    .slicer h5{font-size:13px;margin-bottom:8px}.slicer h5 small{font-weight:400}.slicer .dr{display:flex;align-items:center;gap:8px;margin-bottom:6px}.slicer .dr span{width:44px;font-size:11px;color:var(--muted);flex:none}.slicer .dr .inp{flex:1;min-width:0}
    .slicer .inp{height:34px;padding:0 8px;font-size:12.5px}.slicer small{color:var(--muted);font-size:11px}
    .slicer.years{flex:1;display:flex;flex-direction:column;min-height:0}
    .slicer .chips{display:flex;flex-direction:column;gap:6px;overflow:auto;flex:1;min-height:0}
    .chip{all:unset;box-sizing:border-box;cursor:pointer;text-align:center;font-size:13px;padding:6px 10px;border-radius:6px;background:#EAF5FD;border:1px solid #BFE0F5;color:#1F6C99}
    .chip.on{background:#5BB8F0;color:#0B3550;font-weight:700;border-color:#5BB8F0}
    .xscroll{overflow-x:auto;overflow-y:hidden;cursor:grab}
    @media(max-width:1200px){.board .b1,.board .b2,.board .b3{grid-template-columns:1fr 1fr}}
    @media(max-width:700px){.board .b1,.board .b2,.board .b3{grid-template-columns:1fr}}`;
  document.head.appendChild(css);

  // Validasi role Engineering ke Supabase (bukan hanya menyembunyikan tombol):
  // sesi login diperiksa server, lalu role dibaca dari tabel qc_roles (dilindungi RLS).
  async function verifyEngineering() {
    const u = getUser();
    if (!u || u.role !== 'input' || !sb) return false;
    try {
      const r = await sb.auth.getUser();
      const uid = r && r.data && r.data.user && r.data.user.id;
      if (!uid) return false;
      const q = await sb.from('qc_roles').select('role').eq('id', uid).maybeSingle();
      return !q.error && !!q.data && q.data.role === 'input';
    } catch (e) { return false; }
  }

  // Dialog konfirmasi Hapus Data (tampilan). onYes dipanggil hanya bila pengguna menyetujui.
  function confirmClear(shownCount, onYes) {
    const ov = document.createElement('div');
    ov.className = 'cd-overlay';
    ov.innerHTML = `<div class="cd-box" role="dialog" aria-modal="true">
      <h3>Hapus Data dari Tampilan</h3>
      <dl><dt>Dashboard</dt><dd>${esc(cfg.name)}</dd>
          <dt>Tabel</dt><dd>${esc(cfg.slug)}</dd>
          <dt>Data ditampilkan</dt><dd>${Number(shownCount).toLocaleString('id-ID')} baris</dd></dl>
      <div class="cd-warn"><b>Perhatian:</b> data hanya dikosongkan dari <b>tampilan</b> dashboard ini, <b>bukan dihapus dari database Supabase</b>.
        Yang dikosongkan hanya baris yang <b>sedang tampil sesuai filter</b> (${Number(shownCount).toLocaleString('id-ID')} baris); data di luar filter tetap tampil.
        Data yang disembunyikan bisa ditampilkan lagi kapan saja lewat tombol <b>Tampilkan Data Lama</b> (sesuai filter yang aktif saat itu).
        (Untuk menghapus permanen di database, centang baris lalu pakai "Hapus Terpilih".)</div>
      <div class="cd-actions"><button type="button" class="btn" data-cd="no">Batal</button>
        <button type="button" class="btn danger" data-cd="yes">Ya, kosongkan tampilan</button></div></div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    ov.querySelector('[data-cd="no"]').addEventListener('click', close);
    const yes = ov.querySelector('[data-cd="yes"]');
    yes.addEventListener('click', async () => {
      yes.disabled = true; yes.textContent = 'Memeriksa hak akses…';
      const ok = await verifyEngineering();
      close();
      if (!ok) { toast('Hapus Data tampilan hanya untuk role Engineering.', true); return; }
      onYes();
    });
    document.body.appendChild(ov);
    yes.focus();
  }

  // Dialog pilihan Refresh (hanya muncul saat tampilan sedang dikosongkan). Mengembalikan 'new' | 'all' | null.
  function chooseRefresh() {
    return new Promise(resolve => {
      const ov = document.createElement('div');
      ov.className = 'cd-overlay';
      ov.innerHTML = `<div class="cd-box" role="dialog" aria-modal="true">
        <h3>Refresh Data ${esc(cfg.name)}</h3>
        <p style="font-size:13.5px;color:var(--muted);margin-bottom:14px">Tampilan sedang dikosongkan (${hiddenCount.toLocaleString('id-ID')} baris lama disembunyikan). Pilih yang ingin dilakukan:</p>
        <label class="cd-opt sel"><input type="radio" name="cd-rf" value="new" checked>
          <span><b>Refresh data baru saja</b><small>Ambil data yang baru diinput/diimpor setelah Hapus Data. Data lama tetap tersembunyi.</small></span></label>
        <label class="cd-opt"><input type="radio" name="cd-rf" value="all">
          <span><b>Tampilkan data lama sesuai filter</b><small>Munculkan lagi data yang tadi dikosongkan, hanya yang cocok dengan filter saat ini (dari ${hiddenCount.toLocaleString('id-ID')} baris tersembunyi). Tanpa filter = semuanya.</small></span></label>
        <div class="cd-warn" id="cd-rf-warn"></div>
        <div class="cd-actions"><button type="button" class="btn" data-cd="no">Batal</button>
          <button type="button" class="btn accent" data-cd="yes">Lanjutkan</button></div></div>`;
      const warn = ov.querySelector('#cd-rf-warn');
      const sync = () => {
        const v = ov.querySelector('input[name="cd-rf"]:checked').value;
        ov.querySelectorAll('.cd-opt').forEach(l => l.classList.toggle('sel', l.querySelector('input').checked));
        warn.innerHTML = v === 'all'
          ? '<b>Info:</b> data lama yang cocok dengan filter aktif akan muncul kembali; sisanya tetap tersembunyi. Database tidak berubah.'
          : '<b>Info:</b> hanya data baru yang ditampilkan. Database tidak berubah.';
      };
      const done = v => { ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = e => { if (e.key === 'Escape') done(null); };
      document.addEventListener('keydown', onKey);
      ov.addEventListener('change', sync);
      ov.addEventListener('mousedown', e => { if (e.target === ov) done(null); });
      ov.querySelector('[data-cd="no"]').addEventListener('click', () => done(null));
      ov.querySelector('[data-cd="yes"]').addEventListener('click', () => done(ov.querySelector('input[name="cd-rf"]:checked').value));
      document.body.appendChild(ov);
      sync();
      ov.querySelector('[data-cd="yes"]').focus();
    });
  }

  // Mengosongkan tampilan: hanya baris yang tampil sesuai FILTER saat ini yang disembunyikan (data di luar filter tetap tampil).
  // TIDAK ada operasi tulis/hapus ke Supabase. Daftar id disimpan di browser (per menu).
  async function clearView(rowsShown) {
    const ids = new Set((rowsShown || all).map(r => String(r._id)));
    ids.forEach(i => hidden.add(i));
    hiddenCount = hidden.size;
    all = all.filter(r => !ids.has(String(r._id)));
    cleared = true;
    await saveHidden();
    if (isEng() && !viewShared && !viewWarned) { viewWarned = true; toast('Perhatian: tabel dashboard_view belum ada di Supabase, jadi Hapus Data hanya berlaku di browser ini. Jalankan supabase/23-dashboard-view.sql agar semua role/perangkat ikut.', true); }
    sel.clear();
    sig = '';
    render();
    toast(ids.size.toLocaleString('id-ID') + ' baris ' + cfg.name + ' dikosongkan dari tampilan (sesuai filter). Data di database tetap aman — klik "Tampilkan Data Lama" untuk memunculkannya lagi.');
  }

  // Pilih file Excel -> dashboard HANYA menampilkan baris yang ada di file itu (diambil dari database, tidak upload ulang).
  // SCAR & Rework: dicocokkan lewat nomor (SCAR No. / No. Doc). FTQ & Red Tag: dicocokkan lewat kolom yang sama dengan pengecekan data ganda saat impor.
  async function readKeysFromFile(file) {
    if (!window.XLSX) throw new Error('Library Excel (SheetJS) tidak termuat. Cek koneksi internet lalu muat ulang halaman.');
    const api = window.FtqImportAPI;
    if (mod === 'ftq' || mod === 'rt') {
      if (!api) throw new Error('Modul impor Excel belum termuat. Muat ulang halaman.');
      const sheets = await api.readWorkbook(file, () => {});
      const p = api.parseModule(mod, cfg.fields, sheets, cfg.xl);
      const fn = mod === 'ftq' ? api.keyOf : api.rtKey;
      return { fn, keys: [...new Set(p.rows.map(fn))] };
    }
    const hd = (cfg.xl.find(e => e[0] === 'no') || [])[1];   // 'SCAR No.' / 'No. Doc'
    if (!hd) throw new Error('Menu ini belum mendukung pencocokan dari file.');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const want = String(hd).replace(/\s+/g, '').toLowerCase();
    for (const sn of wb.SheetNames) {
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' });
      for (let i = 0; i < Math.min(aoa.length, 15); i++) {
        const j = aoa[i].findIndex(c => String(c).replace(/\s+/g, '').toLowerCase() === want);
        if (j >= 0) return { fn: r => normNo(r.no), keys: [...new Set(aoa.slice(i + 1).map(r => normNo(r[j])).filter(Boolean))] };
      }
    }
    throw new Error('Kolom "' + hd + '" tidak ditemukan di file ini.');
  }
  async function showOnlyFromFile(file) {
    let rk;
    try { rk = await readKeysFromFile(file); } catch (e) { toast(e.message || String(e), true); return; }
    if (!rk.keys.length) { toast('Tidak ada data yang bisa dibaca dari file ini.', true); return; }
    let found;
    saving++;   // tahan auto-refresh (loadView) agar tidak menimpa pilihan file ini sebelum tersimpan
    fileDirty = true;
    try {
    onlyKeys = new Set(rk.keys); onlyKeyFn = rk.fn;
    await reload(true, true);
    found = fullRows.filter(r => onlyKeys.has(onlyKeyFn(r)));
    const foundKeys = new Set(found.map(onlyKeyFn));
    found.forEach(r => hidden.delete(String(r._id)));     // yang cocok dimunculkan walau tadinya disembunyikan
    hiddenCount = hidden.size; cleared = hidden.size > 0;
    onlyInfo = { name: file.name, shown: found.length, missing: rk.keys.length - foundKeys.size, at: new Date().toISOString() };
    Object.keys(st).forEach(k => delete st[k]);            // kosongkan filter lain agar semua data dari file terlihat
    await saveHidden();
    await reload(true, true);
    } finally { saving--; }
    if (lastShareOk) toast('Tampilan file tersimpan di database — terlihat oleh semua role dan tetap ada setelah logout / restart sampai Tampilkan Data Lama diklik.');
    if (!lastShareOk) toast('PERINGATAN: tampilan dari file ini GAGAL disimpan untuk role lain (hanya terlihat di browser ini). Pastikan supabase/23-dashboard-view.sql sudah dijalankan dan login memakai akun Engineering.', true);
    toast(found.length.toLocaleString('id-ID') + ' data ' + cfg.name + ' dari file ditemukan di database dan ditampilkan.' + (onlyInfo.missing ? ' ' + onlyInfo.missing.toLocaleString('id-ID') + ' data di file tidak ada di database.' : ''));
  }
  async function showAllAgain() {
    saving++; fileDirty = true;
    try { onlyKeys = null; onlyKeyFn = null; onlyInfo = null; await saveHidden(); } finally { saving--; }
    render();
  }

  // Tampilkan kembali data lama yang tersimpan di database SESUAI FILTER yang sedang aktif
  // (tanpa filter = semua data lama). Baris di luar filter tetap tersembunyi.
  async function showOldData() {
    // Tampilan dari file Engineering bertahan (juga setelah restart / login ulang) sampai tombol ini diklik: klik = tampilan file dibatalkan untuk semua role.
    const hadFile = !!onlyKeys;
    if (hadFile) {
      saving++; fileDirty = true;
      try { onlyKeys = null; onlyKeyFn = null; onlyInfo = null; fileSig = ''; await saveHidden(); } finally { saving--; }
    }
    await reload(true, true);                             // ambil data terbaru dari database dulu
    const back = fullRows.filter(r => hidden.has(String(r._id)) && matchFilter(r));
    if (!back.length) {
      if (hadFile) toast('Tampilan dari file dibatalkan untuk semua role. Semua data ' + cfg.name + ' ditampilkan lagi.');
      else toast('Tidak ada data lama yang cocok dengan filter saat ini. Ubah / reset filter lalu coba lagi.', true);
      return;
    }
    back.forEach(r => hidden.delete(String(r._id)));
    hiddenCount = hidden.size; cleared = hidden.size > 0; await saveHidden();
    await reload(true, true);
    toast(back.length.toLocaleString('id-ID') + ' data lama ' + cfg.name + ' ditampilkan kembali sesuai filter' + (cleared ? ' (' + hiddenCount.toLocaleString('id-ID') + ' baris lain masih disembunyikan).' : ' ✔'));
  }

  // Tombol ⟳ Refresh
  async function onRefreshClick() {
    if (!cleared) { await reload(true); toast('Data ' + cfg.name + ' dimuat ulang ✔'); return; }
    const choice = await chooseRefresh();
    if (!choice) return;
    if (choice === 'all') {
      await showOldData();
    } else {
      await reload(true);
      toast(all.length ? all.length + ' data baru ditampilkan ✔' : 'Belum ada data baru sejak tampilan dikosongkan.');
    }
  }

  // Tabel data: tampilkan SEMUA kolom yang diinput (bukan hanya ringkasan), bisa digeser kiri-kanan & atas-bawah
  const numKeys = new Set(['_no', '_year']);
  const xlOrder = cfg.xl && cfg.dash ? cfg.dash.map(k => cfg.xl.find(e => e[0] === k)).filter(Boolean) : cfg.xl;   // SCAR: urutan tabel dashboard (cfg.dash) beda dari urutan Excel
  const allCols = xlOrder
    ? xlOrder.map(([k, h]) => { const f = cfg.fields.find(x => x.k === k) || {}; return { k, l: h, t: f.type === 'date' ? 'date' : (f.type === 'number' || numKeys.has(k)) ? 'num' : undefined }; })
    : cfg.fields.map(f => ({ k: f.k, l: f.label, t: f.type === 'date' ? 'date' : f.type === 'number' ? 'num' : undefined }));
  if (mod === 'rt') { const ix = allCols.findIndex(c => c.k === 'reworkplan'); if (ix >= 0) allCols.splice(ix, 1); }   // kolom Rework Plan tidak ditampilkan di Data Table (tetap ada di Excel)
  const tblCfg = Object.assign({}, cfg, { cols: allCols });

  const nav = perm.input ? { label: 'Input Data', href: pageInput(mod) } : null;

  /* ---------- RED TAG: tabel terbaru per hari + status Close / Rework ----------
     Status dihitung dari data input (Qty vs Qty Rework):
       Close  = Qty Rework >= Qty            -> seluruh qty selesai (Qty Close = Qty)
       Rework = 0 < Qty Rework < Qty         -> sebagian sudah di-rework (Qty Rework = Qty Rework input, sisanya belum)
       Open   = Qty Rework = 0               -> belum di-rework */
  let rtLatest = [];   // isi tabel Red Tag Terbaru terakhir (dipakai export Excel)
  let rtDay = '';   // filter hari update di daftar Close & Rework ('' = semua)

  // ---- Ingat filter terakhir saat pindah menu ----
  // Filter (tahun, bulan, tanggal, problem, dll.), urutan tabel, 'hanya data ganda', dan filter hari Red Tag disimpan per menu
  // di sessionStorage, jadi saat kembali ke menu yang sama tampilannya sama seperti terakhir diatur. Hilang saat logout / refresh browser
  // (sesuai perilaku sesi login). 'maxDay' tidak ikut karena sudah punya penyimpanan sendiri (saveRolePrefs).
  const FKEY = 'qc_filters_' + mod;
  function saveFilters() {
    try {
      const o = {}; Object.keys(st).forEach(k => { if (k !== 'maxDay') o[k] = st[k]; });
      if (!Object.keys(o).length && !tblSort && !dupOnly && !rtDay) sessionStorage.removeItem(FKEY);
      else sessionStorage.setItem(FKEY, JSON.stringify({ st: o, tblSort, dupOnly, rtDay }));
    } catch (e) {}
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(FKEY) || 'null');
    if (saved && saved.st) {
      Object.keys(saved.st).forEach(k => { if (k !== 'maxDay') st[k] = saved.st[k]; });
      tblSort = saved.tblSort || ''; dupOnly = !!saved.dupOnly; rtDay = saved.rtDay || '';
    }
  } catch (e) {}
  // Setelah data pertama dimuat: buang pilihan filter yang sudah tidak ada di data (mis. data dihapus), supaya tabel tidak kosong tanpa sebab.
  let filtersChecked = false;
  function pruneStaleFilters(rows) {
    if (filtersChecked || !rows.length) return;
    filtersChecked = true;
    const has = (get, v) => rows.some(r => get(r) === v);
    const yr = r => String(r.date || '').slice(0, 4);
    if (st.year && !has(yr, st.year)) delete st.year;
    if (st.month && !has(r => String(r.date || '').slice(5, 7), st.month)) delete st.month;
    cfg.filters.forEach(f => { if (st[f.k] && !has(r => r[f.k], st[f.k])) delete st[f.k]; });
    if (st.years) { st.years = st.years.filter(y => has(yr, y)); if (!st.years.length) delete st.years; }
    if (st.problem && st.problemX && !rows.some(r => probVals(r).some(v => v.toLowerCase() === String(st.problem).toLowerCase()))) { delete st.problem; delete st.problemX; }
  }
  const rtQ = r => Number(r.qty) || 0, rtW = r => Number(r.qtyrework) || 0;
  const rtStatus = r => (rtW(r) <= 0 ? 'Open' : rtW(r) >= rtQ(r) ? 'Close' : 'Rework');
  const newestFirst = rows => rows.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (Number(b._id) || 0) - (Number(a._id) || 0));
  const fmtDate = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ''); return m ? m[3] + ' ' + MONTHS[+m[2] - 1].slice(0, 3) + ' ' + m[1] : (d || '-'); };
  const tblScroll = h => h.replace('class="tbl-scroll"', 'class="tbl-scroll dscroll"');

  function showRtDetail(rows, focus, evs, title, skip) {
    const grp = { Open: [], Rework: [], Close: [] };
    rows.forEach(r => grp[rtStatus(r)].push(r));
    // Rework yang terjadi pada rentang filter (dari riwayat update): mis. hari ini +82 pcs
    const dRw = {}; (evs || []).forEach(e => { const k = String(e.r._id); dRw[k] = (dRw[k] || 0) + ((Number(e.l.rw_new) || 0) - (Number(e.l.rw_old) || 0)); });
    const jk = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }) : ''; };
    const meta = {
      Close:  { t: 'Close',                           note: 'Qty Rework ≥ Qty' },
      Rework: { t: 'Sudah Rework, belum keseluruhan', note: '0 < Qty Rework < Qty' },
      Open:   { t: 'Belum Rework',                    note: 'Qty Rework = 0' }
    };
    const cols = [{ k: 'no', l: 'Red Tag No.' }, { k: 'date', l: 'Date', t: 'date' }, { k: 'upd', l: 'Tgl Update', t: 'date' }, { k: 'pn', l: 'Part Number' }, { k: 'project', l: 'Project' }, { k: 'family', l: 'Family' },
      { k: 'reason', l: 'Reason' }, { k: 'qty', l: 'Qty Red Tag', t: 'num' }, { k: 'qrw', l: 'Qty Rework', t: 'num' }, { k: 'drw', l: 'Rework di Filter', t: 'num' }, { k: 'sisa', l: 'Sisa', t: 'num' }, { k: 'stt', l: 'Status', t: 'badge' }];
    const sec = key => {
      const list = grp[key].slice().sort((a, b) => (jk(b._ru) || b.date || '').localeCompare(jk(a._ru) || a.date || '') || (Number(b._id) || 0) - (Number(a._id) || 0)).map(r => ({ _new: r._new, _upd: r._upd, _updAt: r._updAt, _updBy: r._updBy,
        no: r.no, date: r.date, upd: fmtDate(jk(r._ru) || r.date), pn: r.pn, project: r.project, family: r.family, reason: r.reason,
        qty: rtQ(r), qrw: Math.min(rtW(r), rtQ(r)), drw: (dRw[String(r._id)] > 0 ? '+' : '') + (dRw[String(r._id)] || 0), sisa: Math.max(0, rtQ(r) - rtW(r)), stt: rtStatus(r) }));
      return `<div class="rt-dsec${key === focus ? ' hl' : ''}" data-sec="${key}"><div class="head">${meta[key].t}<small>${list.length} red tag · ${sum(list, 'qty')} pcs · rework ${sum(list, 'qrw')} pcs · sisa ${sum(list, 'sisa')} pcs · ${meta[key].note}</small></div>${tblScroll(renderTable({ cols }, list))}</div>`;
    };
    const ov = document.createElement('div');
    ov.className = 'cd-overlay';
    ov.innerHTML = `<div class="dt-box" role="dialog" aria-modal="true">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px"><h3 style="font-size:22px;margin:0">${title || 'Detail Status Red Tag'}</h3>
        <button type="button" class="btn" data-dt="x" style="margin-left:auto">Tutup ✕</button></div>
      ${['Close', 'Rework', 'Open'].filter(k => !(skip || []).includes(k)).map(sec).join('')}</div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    ov.querySelector('[data-dt="x"]').addEventListener('click', close);
    document.body.appendChild(ov);
    ov.querySelectorAll('.tbl-scroll').forEach(e => e.classList.add('dt-tbl'));
    enableAllDrag(ov);
    freezeCols(ov);
    const hl = ov.querySelector('.rt-dsec.hl'); if (hl) hl.scrollIntoView({ block: 'start' });
  }

  /* ---------- EXPORT EXCEL RED TAG (pilihan isi) ---------- */
  function rtDownload(fname, sheets) {
    if (window.XLSX) {
      const wb = XLSX.utils.book_new();
      sheets.forEach(sh => {
        const ws = XLSX.utils.aoa_to_sheet([sh.head].concat(sh.rows));
        ws['!cols'] = sh.head.map((h, i) => ({ wch: Math.min(60, Math.max(String(h).length + 2, ...sh.rows.slice(0, 200).map(r => String(r[i] ?? '').length + 2))) }));
        XLSX.utils.book_append_sheet(wb, ws, sh.name.slice(0, 31));
      });
      XLSX.writeFile(wb, fname + '.xlsx');
    } else {
      const sh = sheets[0], csv = [sh.head].concat(sh.rows).map(l => l.map(x => '"' + String(x ?? '').replace(/"/g, '""') + '"').join(',')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = fname + '.csv'; a.click();
      toast('Library Excel tidak termuat (offline): diunduh sebagai CSV (sheet pertama saja)', true);
    }
  }
  function rtExportSets(rows, evs) {
    const jk = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }) : ''; };
    const fmtT = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/\./g, ':') : ''; };
    const dRw = {}; (evs || []).forEach(e => { const k = String(e.r._id); dRw[k] = (dRw[k] || 0) + ((Number(e.l.rw_new) || 0) - (Number(e.l.rw_old) || 0)); });
    const byUpd = (a, b) => (jk(b._ru) || b.date || '').localeCompare(jk(a._ru) || a.date || '') || (Number(b._id) || 0) - (Number(a._id) || 0);
    const stHead = ['Red Tag No.', 'Date', 'Tgl Update', 'Versigent Part Number', 'Part Number', 'Harness Name', 'Project', 'Family', 'Reason', 'Remarks', 'Qty Red Tag', 'Qty Rework', 'Rework di Filter', 'Sisa', 'Status'];
    const stRow = r => [r.no, r.date, jk(r._ru) || r.date, r.aptivpn, r.pn, r.harness, r.project, r.family, r.reason, r.remarks, rtQ(r), Math.min(rtW(r), rtQ(r)), dRw[String(r._id)] || 0, Math.max(0, rtQ(r) - rtW(r)), rtStatus(r)];
    const stSheet = (name, list) => ({ name, head: stHead, rows: list.slice().sort(byUpd).map(stRow) });
    const grp = { Open: [], Rework: [], Close: [] }; rows.forEach(r => grp[rtStatus(r)].push(r));
    return {
      terbaru: [{ name: 'Red Tag Terbaru', head: ['Red Tag No.', 'Date', 'Versigent Part Number', 'Part Number', 'Project', 'Family', 'Qty (Pcs)', 'Reason', 'Remarks', 'Status', 'Diperbarui', 'Rework Plan', 'Qty Rework'],
        rows: rtLatest.map(r => [r.no, r.date, r.aptivpn, r.pn, r.project, r.family, rtQ(r), r.reason, r.remarks, r._st, fmtT(r._ru), r.reworkplan, rtW(r)])}],
      rework: [stSheet('Detail Status Rework', grp.Rework)],
      close: [stSheet('Detail Status Close', grp.Close)],
      baru: [stSheet('Data New', rows.filter(r => r._new))]
    };
  }
  function rtExportDialog(rows, evs, fallbackAll) {
    const sets = rtExportSets(rows, evs);
    const opts = [
      ['all', 'Data Red Tag (format tabel Detail Red Tag)', 'Semua baris sesuai filter, kolom seperti file Detail Red Tag', null],
      ['terbaru', 'Red Tag Terbaru', 'Isi tabel Red Tag Terbaru (data baru + data lama yang berubah)', sets.terbaru],
      ['rework', 'Detail Status Red Tag Rework', 'Yang masih rework sebagian, urut hari update', sets.rework],
      ['close', 'Detail Status Red Tag Close', 'Yang sudah Close, urut hari update', sets.close],
      ['baru', 'Hanya Data New', 'Baris dengan Remarks "new" dari upload terakhir', sets.baru]
    ];
    const ov = document.createElement('div'); ov.className = 'cd-overlay';
    ov.innerHTML = `<div class="dt-box" role="dialog" aria-modal="true" style="max-width:560px">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:6px"><h3 style="font-size:20px;margin:0">Export Excel Red Tag</h3><button type="button" class="btn" data-x="x" style="margin-left:auto">Tutup ✕</button></div>
      <p style="font-size:13px;color:var(--muted);margin-bottom:14px">Isi file mengikuti filter dashboard yang sedang aktif. Pilih jenis data:</p>
      ${opts.map((o, i) => { const n = o[3] ? o[3].reduce((a, sh) => a + sh.rows.length, 0) : rows.length; return `<label style="display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line);border-radius:10px;margin-bottom:8px;cursor:pointer">
        <input type="radio" name="rtx" value="${o[0]}" ${i === 0 ? 'checked' : ''} style="margin-top:4px"><span><b>${o[1]}</b> <small style="color:var(--muted)">(${n} baris)</small><br><small style="color:var(--muted)">${o[2]}</small></span></label>`; }).join('')}
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px"><button type="button" class="btn" data-x="x">Batal</button><button type="button" class="btn accent" data-x="go">⬇ Download</button></div></div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    ov.querySelectorAll('[data-x="x"]').forEach(b => b.addEventListener('click', close));
    ov.querySelector('[data-x="go"]').addEventListener('click', () => {
      const v = ov.querySelector('input[name=rtx]:checked').value, o = opts.find(x => x[0] === v);
      close();
      if (v === 'all') { fallbackAll(); return; }
      rtDownload('Red_Tag_' + o[1].replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') + '_' + today(), o[3]);
    });
    document.body.appendChild(ov);
  }

  function rtHistHTML(evs) {
    const fmtT = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/\./g, ':') : '-'; };
    const list = evs.slice().sort((a, b) => String(b.l.at).localeCompare(String(a.l.at))).map(({ l, r }) => {
      const q = Number(l.qty) || rtQ(r), o = Number(l.rw_old) || 0, n = Number(l.rw_new) || 0, stt = n <= 0 ? 'Open' : n >= q ? 'Close' : 'Rework';
      return { _new: false, tgl: fmtT(l.at), no: r.no, pn: r.pn, project: r.project, family: r.family, reason: r.reason, qty: q, was: o, now: n,
        delta: (n - o >= 0 ? '+' : '') + (n - o), sisa: Math.max(0, q - n), stt, _d: n - o, _close: stt === 'Close' && !(o >= q) };
    });
    const plus = list.reduce((a, x) => a + Math.max(0, x._d), 0), closed = list.filter(x => x._close).length;
    const cols = [{ k: 'tgl', l: 'Waktu Update' }, { k: 'no', l: 'Red Tag No.' }, { k: 'pn', l: 'Part Number' }, { k: 'project', l: 'Project' }, { k: 'family', l: 'Family' }, { k: 'reason', l: 'Reason' },
      { k: 'qty', l: 'Qty Red Tag', t: 'num' }, { k: 'was', l: 'Rework Sebelumnya', t: 'num' }, { k: 'delta', l: 'Rework Hari Itu', t: 'num' }, { k: 'now', l: 'Total Rework', t: 'num' }, { k: 'sisa', l: 'Sisa', t: 'num' }, { k: 'stt', l: 'Status', t: 'badge' }];
    return `<div class="tbl-card rt-sec"><div class="head">Riwayat Update Rework
        <small>${list.length} update · +${plus} pcs di-rework · ${closed} red tag menjadi Close · menurut hari update, ikut filter tanggal di atas (mis. 90 pcs: kemarin +8, hari ini +82 → Close)</small></div>
      ${rtLogErr ? '<div class="empty" style="padding:22px">Riwayat belum aktif. Jalankan <b>supabase/20-redtag-riwayat.sql</b> di Supabase (SQL Editor), lalu muat ulang halaman.</div>'
        : list.length ? tblScroll(renderTable({ cols }, list)) : '<div class="empty" style="padding:26px 22px">Tidak ada update rework pada rentang filter ini.</div>'}</div>`;
  }

  function rtHTML(rows, evs) {
    // --- 1) Red Tag Terbaru: urut berdasarkan REMARKS yang terakhir diinput/diubah (bukan tanggal) ---
    //     Waktu diisi trigger database (supabase/12-redtag-remarks-terbaru.sql) -> r._ru. Tanpa kolom itu: urut id terbaru.
    const RT_RECENT_MS = 2 * 24 * 60 * 60 * 1000;                          // data terbaru tampil 2 hari, lalu hilang otomatis
    const now = Date.now();
    // Hanya data lama yang DIEDIT (Remarks / Qty). Data baru masuk (impor Excel atau input manual) tidak ikut: waktu edit harus lebih baru dari waktu masuk.
    const recent = rows.filter(r => {
      const t = r._ru ? new Date(r._ru).getTime() : NaN, c = r._ca ? new Date(r._ca).getTime() : NaN;
      return r._new || (!isNaN(t) && now - t <= RT_RECENT_MS && (isNaN(c) || t - c > 5000));    // baris "new" selalu ikut (hijau)
    });
    const byRemarks = recent.sort((a, b) => (b._new ? 1 : 0) - (a._new ? 1 : 0) || (b._ru || b._ca || '').localeCompare(a._ru || a._ca || '') || (Number(b._id) || 0) - (Number(a._id) || 0));
    const fmtDT = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/\./g, ':') : '-'; };
    const latestRows = rtLatest = byRemarks.map(r => ({ ...r, _st: rtStatus(r), ru: fmtDT(r._ru) }));   // _new ikut tersalin
    const dayCols = [
      { k: 'no', l: 'Red Tag No.' }, { k: 'date', l: 'Date', t: 'date' }, { k: 'aptivpn', l: 'Versigent Part No.' }, { k: 'pn', l: 'Part Number' }, { k: 'project', l: 'Project' },
      { k: 'family', l: 'Family' }, { k: 'qty', l: 'Qty (Pcs)', t: 'num' }, { k: 'reason', l: 'Reason' }, { k: 'remarks', l: 'Remarks' }, { k: '_st', l: 'Status', t: 'badge' }, { k: 'ru', l: 'Diperbarui' },
      { k: 'reworkplan', l: 'Rework Plan' }, { k: 'qtyrework', l: 'Qty Rework', t: 'num' }
    ];
    const latest = `<div class="tbl-card rt-sec rt-latest"><div class="head">Red Tag Terbaru
        <small>${latestRows.length} tag · Qty ${sum(latestRows, 'qty')} pcs · Qty Rework ${sum(latestRows, 'qtyrework')} pcs · data baru (Remarks diawali "new", warna hijau) + data lama yang berubah (Remarks / Qty / Qty Rework / Rework Plan) dalam 2 hari terakhir, lalu hilang otomatis</small></div>
      ${latestRows.length ? tblScroll(renderTable({ cols: dayCols }, latestRows)) : '<div class="empty" style="padding:26px 22px">Tidak ada data baru atau perubahan data lama dalam 2 hari terakhir.</div>'}</div>`;

    // --- 2) Status Red Tag yang sudah di-rework (Close / Rework) ---
    const grp = { Close: [], Rework: [], Open: [] };
    rows.forEach(r => grp[rtStatus(r)].push(r));
    const cQty = sum(grp.Close, 'qty');
    const wDone = sum(grp.Rework, 'qtyrework'), wLeft = grp.Rework.reduce((a, r) => a + (rtQ(r) - rtW(r)), 0);
    const oQty = sum(grp.Open, 'qty');
    const stats = `<div class="rt-stats">
      <button type="button" class="rt-stat close" data-rtst="Close" title="Klik untuk melihat detail"><h5>Close</h5><div class="big">${cQty}<small>pcs · ${grp.Close.length} red tag</small></div>
        <div class="sub2"><span>Qty Close <b>${cQty}</b></span><span>Qty Rework <b>0</b></span></div><div class="go">Klik untuk detail ›</div></button>
      <button type="button" class="rt-stat rework" data-rtst="Rework" title="Klik untuk melihat detail"><h5>Rework (sebagian)</h5><div class="big">${wDone}<small>pcs · ${grp.Rework.length} red tag</small></div>
        <div class="sub2"><span>Qty Rework <b>${wDone}</b></span><span>Sisa belum <b>${wLeft}</b></span></div><div class="go">Klik untuk detail ›</div></button>
      <button type="button" class="rt-stat open" data-rtst="Open" title="Klik untuk melihat detail"><h5>Belum Rework</h5><div class="big">${oQty}<small>pcs · ${grp.Open.length} red tag</small></div>
        <div class="sub2"><span>Qty Close <b>0</b></span><span>Qty Rework <b>0</b></span></div><div class="go">Klik untuk detail ›</div></button></div>`;
    // Hari update = hari data ini terakhir diubah (mis. admin edit Qty Rework jadi = Qty -> Close hari itu); tanpa catatan edit: tanggal file
    const jkDay = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }) : ''; };
    const upDay = r => jkDay(r._ru) || r.date || '';
    const stAll = grp.Close.concat(grp.Rework).sort((a, b) => upDay(b).localeCompare(upDay(a)) || (b.date || '').localeCompare(a.date || '') || (Number(b._id) || 0) - (Number(a._id) || 0));
    const dayCnt = {}; stAll.forEach(r => { const d = upDay(r); dayCnt[d] = (dayCnt[d] || 0) + 1; });
    if (rtDay && !dayCnt[rtDay]) rtDay = '';
    const dayOpts = '<option value="">Semua hari update</option>' + Object.keys(dayCnt).sort().reverse().map(d => `<option value="${d}" ${d === rtDay ? 'selected' : ''}>${fmtDate(d)} (${dayCnt[d]})</option>`).join('');
    const stRows = stAll.filter(r => !rtDay || upDay(r) === rtDay).map(r => {
      const status = rtStatus(r);
      return { _new: r._new, _upd: r._upd, _updAt: r._updAt, _updBy: r._updBy, upd: fmtDate(upDay(r)), no: r.no, date: r.date, pn: r.pn, project: r.project, family: r.family, qty: rtQ(r),
        qclose: status === 'Close' ? rtQ(r) : 0, qrework: status === 'Rework' ? rtW(r) : 0, sisa: Math.max(0, rtQ(r) - rtW(r)), status };
    });
    const stCols = [
      { k: 'no', l: 'Red Tag No.' }, { k: 'date', l: 'Date', t: 'date' }, { k: 'upd', l: 'Tgl Update', t: 'date' }, { k: 'pn', l: 'Part Number' }, { k: 'project', l: 'Project' }, { k: 'family', l: 'Family' },
      { k: 'qty', l: 'Qty Red Tag', t: 'num' }, { k: 'qclose', l: 'Qty Close', t: 'num' }, { k: 'qrework', l: 'Qty Rework', t: 'num' }, { k: 'sisa', l: 'Sisa', t: 'num' }, { k: 'status', l: 'Status', t: 'badge' }
    ];
    const status = `<div class="rt-sec"><div class="section-title">Status Red Tag yang Sudah di-Rework</div>${stats}
      <div class="tbl-card"><div class="head">Daftar Close &amp; Rework (${stRows.length} red tag)<small>Close = Qty Rework ≥ Qty · Rework = sebagian · Tgl Update = hari data diubah (mis. admin edit Qty Rework)</small>
        <select class="inp" id="rt-day" style="width:auto;min-width:200px;margin-left:auto" title="Tampilkan menurut hari update">${dayOpts}</select></div>
      ${tblScroll(renderTable({ cols: stCols }, stRows))}</div></div>`;
    return latest + rtHistHTML(evs || []) + status;
  }

  // FTQ — batas defect per hari: total qty defect dalam 1 hari untuk 1 kombinasi Model Harness + Family.
  // Dihitung dari SELURUH data database (bukan hanya yang lolos filter lain), jadi angkanya tetap sama apa pun filter tanggalnya.
  const gNorm = v => String(v == null ? '' : v).replace(/[\s\-_.]+/g, '').toLowerCase();
  const grpKey = r => [String(r.date || '').slice(0, 10), gNorm(r.model), gNorm(r.family)].join('|');
  let grpCache = { src: null, map: null };
  function grpTotal(r) {
    const src = fullRows.length ? fullRows : all;
    if (grpCache.src !== src) {
      const m = new Map(); src.forEach(x => { const k = grpKey(x); m.set(k, (m.get(k) || 0) + (Number(x.qty) || 0)); });
      grpCache = { src, map: m };
    }
    return grpCache.map.get(grpKey(r)) || 0;
  }

  // Penulisan beda spasi / huruf besar-kecil dianggap SAMA ("VF8 NP" = "VF8NP" = "vf8 np"), supaya terhitung bersama di grafik, filter, dan tabel.
  // Yang ditampilkan = penulisan yang paling sering dipakai di data. Hanya tampilan; isi database tidak diubah.
  function canonNames(list) {
    ['model', 'family', 'project'].forEach(f => {
      const groups = new Map();
      list.forEach(r => {
        const v = String(r[f] == null ? '' : r[f]).trim(); if (!v) return;
        const k = gNorm(v), m = groups.get(k) || groups.set(k, new Map()).get(k);
        m.set(v, (m.get(v) || 0) + 1);
      });
      const pick = new Map();
      groups.forEach((m, k) => {
        let best = null, bc = -1;
        m.forEach((c, v) => { if (c > bc || (c === bc && v.length > best.length)) { best = v; bc = c; } });   // seri: pilih yang lebih panjang (ber-spasi)
        pick.set(k, best);
      });
      list.forEach(r => { const v = String(r[f] == null ? '' : r[f]).trim(); if (v) r[f] = pick.get(gNorm(v)); });
    });
    return list;
  }

  // Filter PROBLEM (semua menu): FTQ = Problem, SCAR = Problem Description, Red Tag = Reason, Rework = Jenis Masalah
  const PROB = { ftq: 'problem', scar: 'desc', rt: 'reason', rw: '_jenis' }[mod];
  const probVals = r => [].concat(PROB && r[PROB] != null ? r[PROB] : []).map(v => String(v).trim()).filter(Boolean);
  function matchProb(r) {
    const q = String(st.problem || '').trim().toLowerCase();
    if (!q) return true;
    const vs = probVals(r).map(v => v.toLowerCase());
    return st.problemX ? vs.includes(q) : vs.some(v => v.includes(q));     // dipilih dari daftar = persis sama; diketik = mengandung teks
  }

  // Apakah baris cocok dengan filter yang sedang aktif (dipakai tampilan tabel DAN pemulihan data lama)
  function matchFilter(r, ignoreMax) {
    if (!matchProb(r)) return false;
    if (!ignoreMax && mod === 'ftq' && +st.maxDay > 0 && grpTotal(r) > +st.maxDay) return false;   // kelompok hari×model×family melebihi batas
    if (onlyKeys && !isFileOff() && !onlyKeys.has(onlyKeyFn(r))) return false;   // mode 'hanya data dari file'
    if (cfg.board) {
      const ys = new Set(st.years || []);
      return (!st.iFrom || r.date >= st.iFrom) && (!st.iTo || r.date <= st.iTo) &&
        (!st.pFrom || (r.proddate && r.proddate >= st.pFrom)) && (!st.pTo || (r.proddate && r.proddate <= st.pTo)) &&
        (!ys.size || ys.has(r.date.slice(0, 4)));
    }
    return (!st.year  || r.date.slice(0, 4) === st.year) &&
      (!st.month || r.date.slice(5, 7) === st.month) &&
      (!st.dFrom || r.date.slice(0, 10) >= st.dFrom) && (!st.dTo || r.date.slice(0, 10) <= st.dTo) &&
      cfg.filters.every(f => !st[f.k] || r[f.k] === st[f.k]);
  }

  function render() {
    saveFilters();   // ingat filter terakhir untuk saat pindah menu
    const oldScroll = app.querySelector('.tbl-scroll');
    const keep = oldScroll ? [oldScroll.scrollTop, oldScroll.scrollLeft] : null;
    const optSrc = cleared && fullRows.length ? fullRows : all;   // pilihan filter ikut memuat data yang disembunyikan, supaya bisa dipilih lalu dipulihkan
    const years = [...new Set(optSrc.map(r => r.date.slice(0, 4)))].sort();
    const monthOpts = MONTHS.map((m, i) => ({ v: String(i + 1).padStart(2, '0'), t: m }));
    const fvals = cfg.filters.map(f => [...new Set(optSrc.map(r => r[f.k]).filter(Boolean))].sort());
    const opt = (vals, sel) => '<option value="">All</option>' + vals.map(v => {
      const val = v.v ?? v, txt = v.t ?? v;
      return `<option value="${esc(val)}" ${String(val) === sel ? 'selected' : ''}>${esc(txt)}</option>`;
    }).join('');

    // Kontrol filter Problem: <=30 pilihan -> dropdown (persis), lebih banyak -> kotak ketik + saran (mengandung teks)
    const pvals = [...new Set(optSrc.flatMap(probVals).concat(st.problem && st.problemX ? [st.problem] : []))].sort((a, b) => a.localeCompare(b));
    const probCell = pvals.length <= 30
      ? `<div><label>PROBLEM</label><select class="inp" data-pf="x">${opt(pvals, st.problem || '')}</select></div>`
      : `<div><label>PROBLEM</label><input class="inp" data-pf="t" list="pf-list" autocomplete="off" placeholder="Ketik / pilih problem…" value="${esc(st.problem || '')}"><datalist id="pf-list">${pvals.slice(0, 400).map(v => `<option value="${esc(v)}">`).join('')}</datalist></div>`;

    const board = !!cfg.board;
    const yset = new Set(st.years || []);
    const rows = st.zero && mod === 'ftq' ? [] : sortRows(all).filter(r => matchFilter(r));

    decorate(rows);

    // ----- Data Table: identifikasi data ganda (Red Tag) & urutan -----
    // Data ganda Red Tag = Part Number yang sama (beda tanggal / reason / qty tetap dihitung ganda)
    const nk = v => String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
    const dupKey = r => nk(r.pn);
    let dupGroups = 0, dupRows = 0;
    if (mod === 'rt') {
      const cnt = new Map(); all.forEach(r => { const k = dupKey(r); if (k) cnt.set(k, (cnt.get(k) || 0) + 1); });
      rows.forEach(r => { const c = cnt.get(dupKey(r)); r._dup = c > 1 ? '×' + c : ''; });
      const seenK = new Set(); rows.forEach(r => { if (r._dup) { dupRows++; seenK.add(dupKey(r)); } }); dupGroups = seenK.size;
    }
    let tblRows = rows;
    if (mod === 'rt' && dupOnly) tblRows = tblRows.filter(r => r._dup);
    const ordMap = { close: { Close: 0, Rework: 1, Open: 2 }, rework: { Rework: 0, Close: 1, Open: 2 }, open: { Open: 0, Rework: 1, Close: 2 } };
    if (mod === 'rt' && ordMap[tblSort]) tblRows = tblRows.slice().sort((a, b) => ordMap[tblSort][rtStatus(a)] - ordMap[tblSort][rtStatus(b)]);   // stabil: di dalam tiap status tetap terbaru dulu
    else if (mod === 'rt' && tblSort === 'dup') {
      // Part Number yang sama dikelompokkan berdampingan; di dalam kelompok urut dari tanggal input terbaru ke terlama.
      // Kelompok ganda di atas (kelompok dengan tanggal terbaru lebih dulu), baris non-ganda di bawah dengan urutan semula.
      const newer = (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b._ca || '').localeCompare(String(a._ca || '')) || (Number(b._id) || 0) - (Number(a._id) || 0);
      const top = new Map(); rows.forEach(r => { if (r._dup) { const k = dupKey(r), d = String(r.date || ''); if (!top.has(k) || d > top.get(k)) top.set(k, d); } });
      tblRows = tblRows.slice().sort((a, b) => {
        if (!!a._dup !== !!b._dup) return a._dup ? -1 : 1;
        if (!a._dup) return 0;
        const ka = dupKey(a), kb = dupKey(b);
        return ka === kb ? newer(a, b) : top.get(kb).localeCompare(top.get(ka)) || ka.localeCompare(kb);
      });
    }
    else if (mod === 'ftq' && tblSort === 'qty') tblRows = tblRows.slice().sort((a, b) => (Number(b.qty) || 0) - (Number(a.qty) || 0));   // qty terbanyak dulu; qty sama tetap terbaru dulu
    if (tblRows !== rows) tblRows.forEach((r, i) => { r._no = i + 1; });
    // Batasi jumlah baris DOM yang dirender. Semua data tetap tersedia untuk KPI,
    // grafik, filter, ekspor Excel, dan fitur lain.
    const ftqPageCount = mod === 'ftq' ? Math.max(1, Math.ceil(tblRows.length / FTQ_TABLE_PAGE_SIZE)) : 1;
    if (mod === 'ftq') ftqTablePage = Math.min(Math.max(1, ftqTablePage), ftqPageCount);
    const tableRowsToRender = mod === 'ftq'
      ? tblRows.slice((ftqTablePage - 1) * FTQ_TABLE_PAGE_SIZE, ftqTablePage * FTQ_TABLE_PAGE_SIZE)
      : tblRows;
    const ftqPager = mod === 'ftq' ? `<div class="ftq-pager">
      <span>Menampilkan <b>${tblRows.length ? ((ftqTablePage - 1) * FTQ_TABLE_PAGE_SIZE + 1).toLocaleString('id-ID') : 0}–${Math.min(ftqTablePage * FTQ_TABLE_PAGE_SIZE, tblRows.length).toLocaleString('id-ID')}</b> dari <b>${tblRows.length.toLocaleString('id-ID')}</b> data</span>
      <div class="ftq-pager-actions">
        <button type="button" class="btn" id="ftq-page-prev" ${ftqTablePage <= 1 ? 'disabled' : ''}>‹ Sebelumnya</button>
        <span>Halaman ${ftqTablePage.toLocaleString('id-ID')} / ${ftqPageCount.toLocaleString('id-ID')}</span>
        <button type="button" class="btn" id="ftq-page-next" ${ftqTablePage >= ftqPageCount ? 'disabled' : ''}>Berikutnya ›</button>
      </div>
    </div>` : '';
    const sortOpts = mod === 'rt'
      ? [['', 'Terbaru (default)'], ['close', 'Status: Close dulu'], ['rework', 'Status: Rework dulu'], ['open', 'Status: Belum rework dulu'], ['dup', 'Data ganda dulu']]
      : mod === 'ftq' ? [['', 'Default'], ['qty', 'Qty terbanyak dulu']] : null;
    const hidePills = user.role !== 'admin';   // semua role kecuali Admin: hanya keterangan hijau yang tampil, sisanya di balik panah
    const pillsHTML = () => { const p = getPills(); return p.kpi + p.upd + p.adm; };
      // Keterangan warna baris: untuk Supervisor & Other hanya pil HIJAU (data baru) yang tampil di luar;
      // kartu total (oranye), biru (Engineering), dan ungu (Admin) ikut disembunyikan di balik panah yang sama.
    const getPills = () => ({
        kpi: kpiUpto ? `<div class="new-note" style="margin-right:8px;background:#FFF4E5;border-color:#F3D3A5;color:#8A5A12"><i style="background:#CD7925"></i>Kartu total = kumulatif sampai ${fmtDate(kpiUpto)}, hanya yang BELUM close (${kpiRows.length} red tag) · klik kartu untuk melihat daftarnya</div>` : '',
        upd: updCount ? `<div class="new-note upd-note" style="margin-right:8px"><i></i>Baris biru = diperbarui oleh Engineering, 2 hari terakhir (${updCount} baris)</div>` : '',
        adm: updAdmCount ? `<div class="new-note adm-note" style="margin-right:8px"><i></i>Baris ungu = diperbarui oleh Admin, 2 hari terakhir (${updAdmCount} baris)</div>` : ''
      });

    // Dibangun saat dipakai di template (setelah kpiUpto / updCount / newCount terhitung)
    const buildNoteBlock = () => {
      // Semua pemberitahuan (batas defect, hanya dari file, tampilan dikosongkan) disembunyikan di balik SATU tanda panah kecil.
      // Klik panah untuk membuka keterangan + tombolnya; tanpa klik, tampilan tampak biasa.
      const pills = getPills();
      const noteBanners = [];
      if (mod === 'ftq' && +st.maxDay > 0) {
        const gAll = new Set(all.filter(r => matchFilter(r, true)).map(grpKey)), gShow = new Set(rows.map(grpKey));
        noteBanners.push(`<div class="clear-banner" style="background:#E8F2FF;border-color:#A9CBF5;color:#17407A">Filter batas defect aktif: hanya hari dengan total defect <b>≤ ${+st.maxDay}</b> per Model Harness + Family. Tampil <b>${gShow.size.toLocaleString('id-ID')}</b> kelompok (hari × model × family)${gAll.size > gShow.size ? `, <b>${(gAll.size - gShow.size).toLocaleString('id-ID')}</b> kelompok disembunyikan karena melebihi batas` : ''}.${isEng() ? ' <button type="button" class="btn" id="f-maxoff" style="margin-left:8px;padding:4px 12px">Matikan Batas</button>' : ''}</div>`);
      }
      if (onlyKeys && onlyInfo && isFileOff()) {
        noteBanners.push(`<div class="clear-banner" style="background:#E8F2FF;border-color:#A9CBF5;color:#17407A">Menampilkan data sesuai <b>filter Anda</b> (bukan tampilan file <b>${esc(onlyInfo.name)}</b> dari Engineering). <button type="button" class="btn" id="f-onlyback" style="margin-left:8px;padding:4px 12px">Kembali ke tampilan file Engineering</button></div>`);
      } else if (onlyKeys && onlyInfo) {
        noteBanners.push(`<div class="clear-banner" style="background:#E8F2FF;border-color:#A9CBF5;color:#17407A">Hanya menampilkan <b>${onlyInfo.shown.toLocaleString('id-ID')}</b> data dari file <b>${esc(onlyInfo.name)}</b>${onlyInfo.missing ? ` (${onlyInfo.missing.toLocaleString('id-ID')} data di file tidak ditemukan di database)` : ''}.${!isEng() ? ' Ubah filter mana pun untuk melihat semua data sesuai pilihan Anda.' : ''}${isEng() ? ' <button type="button" class="btn" id="f-onlyoff" style="margin-left:8px;padding:4px 12px" title="Batalkan tampilan file untuk semua role dan tampilkan data lama">👁 Tampilkan Data Lama</button>' : ''}</div>`);
      }
      if (cleared) {
        noteBanners.push(`<div class="clear-banner">Tampilan dikosongkan (${hiddenCount.toLocaleString('id-ID')} baris lama disembunyikan). Data di database Supabase <b>tidak</b> dihapus. Data baru akan muncul otomatis.${isEng() ? ' <button type="button" class="btn" id="f-showold" style="margin-left:8px;padding:4px 12px">👁 Tampilkan Data Lama (sesuai filter)</button>' : ''}</div>`);
      }
      if (hidePills) [pills.kpi, pills.upd, pills.adm].forEach(h => { if (h) noteBanners.push(h); });
      const noteBlock = !noteBanners.length ? ''
        : user.role === 'admin' ? noteBanners.join('')          // Admin: pemberitahuan tampil biasa; Engineering, Supervisor, Other: disembunyikan di balik panah
        : `<div class="mx-wrap"><button type="button" class="mx-arrow" id="f-maxtoggle" aria-label="">${maxNoteOpen ? '‹' : '›'}</button>${maxNoteOpen ? `<div class="mx-list">${noteBanners.join('')}</div>` : ''}</div>`;
      return noteBlock;
    };
    const sortCtl = sortOpts ? `<span class="tsort"><label>Urutkan <select id="t-sort">${sortOpts.map(([v, t]) => `<option value="${v}" ${v === tblSort ? 'selected' : ''}>${t}</option>`).join('')}</select></label>${mod === 'rt' ? `<label><input type="checkbox" id="t-dup" ${dupOnly ? 'checked' : ''}> Hanya data ganda</label><span class="tdupinfo">${dupRows ? dupGroups.toLocaleString('id-ID') + ' kelompok ganda · ' + dupRows.toLocaleString('id-ID') + ' baris' : 'tidak ada data ganda'}</span>` : ''}</span>` : '';
    // Red Tag: filter tanggal/bulan/tahun berlaku untuk TANGGAL FILE *atau* HARI DATA DIUBAH (mis. data 2 hari lalu yang diedit hari ini tetap
    // muncul saat filter "Hari Ini"). Dipakai untuk Red Tag Terbaru, Status Rework, dan Daftar Close & Rework; kartu total & Data Table tetap menurut tanggal file.
    let rowsExt = rows, kpiRows = rows, kpiUpto = '', kpiOpen = null;
    if (mod === 'rt' && !board) {
      const jk = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }) : ''; };
      const okDay = d => !!d && (!st.year || d.slice(0, 4) === st.year) && (!st.month || d.slice(5, 7) === st.month) && (!st.dFrom || d >= st.dFrom) && (!st.dTo || d <= st.dTo);
      rowsExt = sortRows(all).filter(r => matchProb(r) && cfg.filters.every(f => !st[f.k] || r[f.k] === st[f.k]) && (okDay((r.date || '').slice(0, 10)) || okDay(jk(r._ru))));
      decorate(rowsExt);
      // Kartu total Red Tag = KUMULATIF sampai tanggal akhir filter (atau hari ini): semua red tag sejak awal yang tanggalnya <= tanggal itu
      // (filter Project/Family tetap berlaku). Jadi filter "Hari Ini" tidak lagi menampilkan 0 bila belum ada red tag baru hari itu.
      kpiUpto = st.dTo || today();
      kpiRows = sortRows(all).filter(r => matchProb(r) && cfg.filters.every(f => !st[f.k] || r[f.k] === st[f.k]) && (r.date || '').slice(0, 10) <= kpiUpto);
      // ...dan hanya yang BELUM Close (Open + Rework sebagian); kartu bisa diklik untuk melihat daftarnya
      kpiRows = kpiOpen = kpiRows.filter(r => rtStatus(r) !== 'Close');
    }
    // Riwayat update rework: kejadian yang HARI UPDATE-nya masuk filter tanggal/bulan/tahun (+ filter Project/Family dari red tag-nya)
    let rtEvents = [];
    if (mod === 'rt' && !board) {
      const byId = new Map(all.map(r => [String(r._id), r]));
      const jk2 = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }) : ''; };
      rtEvents = rtLog.map(l => ({ l, r: byId.get(String(l.redtag_id)), day: jk2(l.at) })).filter(e => e.r && e.day &&
        (!st.year || e.day.slice(0, 4) === st.year) && (!st.month || e.day.slice(5, 7) === st.month) && (!st.dFrom || e.day >= st.dFrom) && (!st.dTo || e.day <= st.dTo) &&
        matchProb(e.r) && cfg.filters.every(f => !st[f.k] || e.r[f.k] === st[f.k]));
    }
    // Tandai data dari upload/input TERBARU (waktu masuk = created_at; satu gelombang = 10 menit terakhir). Hijau di tabel.
    let newCount = 0, updCount = 0, updAdmCount = 0;
    if (mod === 'rt') {
      // Red Tag: data baru = Remarks di Excel diberi warna biru & diawali kata "new" (mis. "new (Menunggu Kedatangan Material)")
      // ...dan hanya dari file TERAKHIR yang diupload. Baris "new" bisa baris baru ATAU data lama yang Remarks-nya diperbarui file itu,
      // jadi dipakai waktu terakhir baris disentuh upload = yang terbaru dari (Remarks diubah, data masuk); satu upload = 10 menit dari yang paling baru.
      const tt = v => (v ? new Date(v).getTime() : NaN);
      const tl = r => { const a = tt(r._ru), b = tt(r._ca); return isNaN(a) ? b : isNaN(b) ? a : Math.max(a, b); };
      const tsr = all.map(tl).filter(t => !isNaN(t)), mxc = tsr.length ? Math.max(...tsr) : NaN;
      const spread = !isNaN(mxc) && tsr.some(t => mxc - t > 10 * 60 * 1000);
      const mxd = all.reduce((m, r) => (r.date > m ? r.date : m), '');
      const inLast = r => spread ? (!isNaN(tl(r)) && mxc - tl(r) <= 10 * 60 * 1000) : r.date === mxd;
      all.forEach(r => { r._new = /^\s*new\b/i.test(r.remarks || '') && inLast(r); });
      newCount = rows.filter(r => r._new).length;
      // Data diperbarui (Remarks / Qty / Qty Rework / Rework Plan diubah lewat edit atau upload) dalam 2 hari terakhir = biru; baris baru tetap hijau
      const jt = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(/\./g, ':') : ''; };
      all.forEach(r => {
        const t = r._ru ? new Date(r._ru).getTime() : NaN, c = r._ca ? new Date(r._ca).getTime() : NaN;
        r._upd = !r._new && !isNaN(t) && Date.now() - t <= 2 * 24 * 60 * 60 * 1000 && (isNaN(c) || t - c > 5000);
        r._updAt = r._upd ? jt(r._ru) : '';
        r._updBy = r._upd && r.updated_by === 'admin' ? 'admin' : (r._upd ? 'input' : '');   // Admin = ungu, Engineering (atau data lama tanpa catatan pengubah) = biru
      });
      updCount = rows.filter(r => r._upd && r._updBy !== 'admin').length;
      updAdmCount = rows.filter(r => r._upd && r._updBy === 'admin').length;
    } else { const ts = all.map(r => (r._ca ? new Date(r._ca).getTime() : NaN)).filter(t => !isNaN(t));
      const mx = ts.length ? Math.max(...ts) : NaN;
      if (!isNaN(mx) && ts.some(t => mx - t > 10 * 60 * 1000)) {          // bila semua baris masuk bersamaan, tidak ada yang 'terbaru'
        all.forEach(r => { const t = r._ca ? new Date(r._ca).getTime() : NaN; r._new = !isNaN(t) && mx - t <= 10 * 60 * 1000; });
        newCount = rows.filter(r => r._new).length;
      } else all.forEach(r => { r._new = false; }); }
    const kpis = board ? [] : cfg.kpis(kpiRows).map(k => kpiOpen ? { ...k, l: k.l + ' · belum close' } : k);

    const charts = cfg.charts.map((c, ci) => {
      const m = {};
      rows.forEach(r => {
        [].concat(r[c.k] ?? []).forEach(key => {            // kunci boleh berupa daftar (mis. project "VF6, VF7")
          if (!key) return;
          m[key] = (m[key] || 0) + (c.sum ? (Number(r[c.sum]) || 0) : 1);
        });
      });
      const arr = Object.entries(m).sort((a, b) => b[1] - a[1]);
      if (c.pie) return `<div class="chart"><h4>${c.t}</h4>${arr.length ? `<div class="pie-wrap col"><div class="gbox"><canvas id="c-pie-${ci}"></canvas></div><div class="pie-legend dscroll" id="c-pie-${ci}-lg">${legendHTML(arr.map(e => e[0]), arr.map(e => e[1]), cfg.top3 ? c.k : '')}</div></div>` : '<div class="empty">Tidak ada data</div>'}</div>`;
      const max = arr.length ? arr[0][1] : 1;
      const bars = arr.length
        ? arr.map(([k, v], i) => `<div class="bar-row${cfg.top3 ? ' click' : ''}"${cfg.top3 ? ` data-ck="${esc(c.k)}" data-cv="${esc(k)}"` : ''}><div class="lab" title="${esc(k)}">${esc(k)}</div>
            <div class="track"><div class="fill" style="width:${(v / max * 100).toFixed(1)}%;background:${COLORS[i % COLORS.length]}"></div></div>
            <div class="num">${v}</div></div>`).join('')
        : '<div class="empty">Tidak ada data</div>';
      return `<div class="chart"><h4>${c.t}${arr.length > 7 ? ' <span class="hint">· ' + arr.length + ' item — geser/drag ke bawah</span>' : ''}</h4><div class="bars-scroll dscroll">${bars}</div></div>`;
    }).join('');

    const filterCells = `<div><label>YEAR</label><select class="inp" data-f="year">${opt(years, st.year || '')}</select></div>
        <div><label>MONTH</label><select class="inp" data-f="month">${opt(monthOpts, st.month || '')}</select></div>
        ${cfg.filters.map((f, i) => `<div><label>${f.label.toUpperCase()}</label><select class="inp" data-f="${f.k}">${opt(fvals[i], st[f.k] || '')}</select></div>`).join('')}
        ${probCell}
        ${mod === 'ftq' && isEng() ? `<div class="f-max"><label title="Tampilkan hanya hari yang total defect-nya pada 1 Model Harness + Family tidak lebih dari angka ini. Kosongkan = tampilkan semua.">BATAS DEFECT / HARI / MODEL+FAMILY</label><input type="number" min="1" step="1" class="inp" data-b="maxDay" placeholder="mis. 5 (kosong = semua)" value="${esc(st.maxDay || '')}"></div>` : ''}
        <div class="f-dates"><div><label>DARI TANGGAL</label><input type="date" class="inp" data-b="dFrom" value="${esc(st.dFrom || '')}"></div>
          <div><label>SAMPAI TANGGAL</label><input type="date" class="inp" data-b="dTo" value="${esc(st.dTo || '')}"></div>
          <div class="f-quick"><button type="button" class="chip" data-dq="today">Hari Ini</button><button type="button" class="chip" data-dq="7">7 Hari</button><button type="button" class="chip" data-dq="30">30 Hari</button><button type="button" class="chip" data-dq="month">Bulan Ini</button><button type="button" class="chip" data-dq="clear">Semua Tanggal</button></div></div>`;
    const probBars = (() => {
      if (!board) return { n: 0, html: '' };
      const m = {}; rows.forEach(r => probVals(r).forEach(k => { m[k] = (m[k] || 0) + (Number(r.qty) || 0); }));
      const arr = Object.entries(m).sort((a, b) => b[1] - a[1]), max = arr.length ? arr[0][1] || 1 : 1;
      return { n: arr.length, html: arr.length ? arr.map(([k, v], i) => `<div class="bar-row"><div class="lab" title="${esc(k)}">${esc(k)}</div><div class="track"><div class="fill" style="width:${(v / max * 100).toFixed(1)}%;background:${COLORS[i % COLORS.length]}"></div></div><div class="num">${v}</div></div>`).join('') : '<div class="empty">Tidak ada data</div>' };
    })();
    const boardYears = [...new Set(optSrc.map(r => r.date.slice(0, 4)))].sort();
    const boardHTML = !board ? '' : `<div class="board">
      <div class="b-row b1">
        <div class="chart"><h4>Total Scar by Model</h4><div class="pie-wrap"><div class="gbox"><canvas id="b-model"></canvas></div><div class="pie-legend dscroll" id="b-model-lg"></div></div></div>
        <div class="chart"><h4>Total Scar by Family</h4><div class="gbox"><canvas id="b-family"></canvas></div></div>
        <div class="chart"><h4>Total Scar by Month</h4><div class="gbox"><canvas id="b-month"></canvas></div></div>
        <div class="b-slicers">
          <div class="slicer"><h5>Issue Date <small>${st.iFrom || st.iTo ? '· dipilih' : '· All Periods'}</small></h5><div class="dr"><span>Dari</span><input type="date" class="inp" data-b="iFrom" value="${esc(st.iFrom || '')}"></div><div class="dr"><span>Sampai</span><input type="date" class="inp" data-b="iTo" value="${esc(st.iTo || '')}"></div></div>
          <div class="slicer"><h5>Production Date <small>${st.pFrom || st.pTo ? '· dipilih' : '· All Periods'}</small></h5><div class="dr"><span>Dari</span><input type="date" class="inp" data-b="pFrom" value="${esc(st.pFrom || '')}"></div><div class="dr"><span>Sampai</span><input type="date" class="inp" data-b="pTo" value="${esc(st.pTo || '')}"></div></div>
          <div class="slicer years"><h5>Years</h5><div class="chips dscroll">${boardYears.map(y => `<button type="button" class="chip${yset.has(y) ? ' on' : ''}" data-year="${y}">${y}</button>`).join('') || '<small>Tidak ada data</small>'}</div></div>
        </div>
      </div>
      <div class="b-row b2">
        <div class="chart"><h4>Total Scar by Scar Level</h4><div class="gbox"><canvas id="b-level"></canvas></div></div>
        <div class="chart"><h4>Total Scar by Status</h4><div class="xscroll dscroll" id="b-status-x"><div id="b-status-w" style="height:250px"><canvas id="b-status"></canvas></div></div></div>
        <div class="chart"><h4>Total Scar by 4M Analysis</h4><div class="pie-wrap col"><div class="gbox"><canvas id="b-4m"></canvas></div><div class="pie-legend dscroll" id="b-4m-lg"></div></div></div>
        <div class="chart"><h4>Total Scar by Years</h4><div class="gbox"><canvas id="b-years"></canvas></div></div>
      </div>
      <div class="b-row b3">
        <div class="chart"><h4>Total Scar by Plant</h4><div class="gbox"><canvas id="b-plant"></canvas></div></div>
        <div class="chart"><h4>Ringkasan Close Date <small style="text-transform:none;letter-spacing:0;color:var(--muted);font-weight:400">· klik untuk detail</small></h4><div class="cs-grid" id="b-closesum"></div></div>
      </div>
    </div>`;
    const top3HTML = (!cfg.top3 || board) ? '' : top3Cards(rows);

    app.innerHTML = topbar(cfg.name + ' Dashboard', nav) + `<div class="page">
      <div class="filters"${board ? ' style="grid-template-columns:1fr;padding:12px 20px"' : ''}>
        ${board ? `<div style="max-width:380px">${probCell}</div>` : filterCells}
        <div class="btnrow wide"><button class="btn" id="f-reset">Reset Filter</button>${isEng() ? '<button class="btn" id="f-fromfile" title="Tampilkan hanya data yang ada di file Excel (data diambil dari database, tidak upload ulang)">📄 Tampilkan dari File</button><input type="file" id="f-fromfile-in" accept=".xlsx,.xls,.csv" hidden>' : ''}<button class="btn" id="f-refresh" title="Refresh data / kembalikan data">⟳ Refresh</button>${user.role === 'input' ? '<button class="btn" id="f-import" title="Impor data dari file Excel">⬆ Import</button>' : ''}${user.role === 'input' ? '<button class="btn danger" id="f-clear" title="Kosongkan tampilan dashboard saja (database Supabase tidak diubah)">🗑 Hapus Data</button>' : ''}${perm.export ? (mod === 'ftq' ? '<label class="export-choice" style="display:inline-flex;align-items:center;gap:6px"><select id="f-export-mode" class="inp" style="width:auto;min-width:210px"><option value="all-weekly">Excel keseluruhan + grafik mingguan</option><option value="by-problem">Excel per Problem (sesuai filter)</option></select><button class="btn green" id="f-export">⬇ Export</button></label>' : '<button class="btn green" id="f-export">⬇ Excel</button>') : ''}</div>
      </div>
      ${buildNoteBlock()}
      ${hidePills ? '' : pillsHTML()}
      ${newCount ? `<div class="new-note"><i></i>Baris hijau = data baru (${mod === 'rt' ? 'Remarks &quot;new&quot; dari file terakhir diupload' : 'upload/input terbaru'}) · ${newCount} baris</div>` : ''}
      ${board ? boardHTML : `<div class="kpis">${kpis.map(k => `<div class="kpi${kpiOpen ? ' click' : ''}"${kpiOpen ? ' data-kpi="open" title="Klik untuk melihat red tag yang belum close"' : ''}><div class="v">${k.v}</div><div class="l">${k.l}</div></div>`).join('')}</div>
      ${mod === 'rt' ? rtHTML(rowsExt, rtEvents) : ''}
      ${top3HTML}
      ${mod === 'rw' ? `
      <div class="graphs">
        <div class="chart"><h4>Tren per Bulan</h4><div class="gbox"><canvas id="g-trend"></canvas></div></div>
        <div class="chart"><h4>${esc(cfg.pie ? cfg.pie.t : 'Komposisi — ' + cfg.charts[0].t)}</h4><div class="pie-wrap col"><div class="gbox"><canvas id="g-pie"></canvas></div><div class="pie-legend dscroll" id="g-pie-lg"></div></div></div>
      </div>
      <div class="charts">${charts}</div>` : `
      <div class="charts">${charts}</div>
      <div class="graphs">
        <div class="chart"><h4>Tren per Bulan</h4><div class="gbox"><canvas id="g-trend"></canvas></div></div>
        <div class="chart"><h4>${esc(cfg.pie ? cfg.pie.t : 'Komposisi — ' + cfg.charts[0].t)}</h4><div class="pie-wrap col"><div class="gbox"><canvas id="g-pie"></canvas></div><div class="pie-legend dscroll" id="g-pie-lg"></div></div></div>
      </div>`}`}
      <div class="tbl-card tbl-${mod}"><div class="head">Data Table (${tblRows.length.toLocaleString('id-ID')} baris)<small>${mod === 'ftq' ? '50 baris per halaman · grafik dan KPI tetap menghitung seluruh data sesuai filter' : 'geser / drag tabel (atas-bawah & kiri-kanan) untuk melihat semua data'}</small>${sortCtl}${canDelete() ? '<button type="button" class="btn danger" id="f-delsel" disabled>Hapus Terpilih (0)</button>' : ''}</div>${renderTable(tblCfg, tableRowsToRender, canDelete() ? { select: true, edit: true } : undefined)}${ftqPager}</div>
    </div>`;

    bindCommon();
    if (mod === 'ftq') {
      const prev = $('#ftq-page-prev'), next = $('#ftq-page-next');
      if (prev) prev.addEventListener('click', () => { if (ftqTablePage > 1) { ftqTablePage--; render(); } });
      if (next) next.addEventListener('click', () => { if (ftqTablePage < ftqPageCount) { ftqTablePage++; render(); } });
    }
    { const ts = $('#t-sort'), td = $('#t-dup');
      if (ts) ts.addEventListener('change', () => { tblSort = ts.value; if (mod === 'ftq') ftqTablePage = 1; render(); });
      if (td) td.addEventListener('change', () => { dupOnly = td.checked; if (mod === 'ftq') ftqTablePage = 1; render(); }); }
    app.querySelectorAll('[data-dq]').forEach(b => b.addEventListener('click', () => {
      const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      const now = new Date(), q = b.dataset.dq;
      if (q === 'clear') { delete st.dFrom; delete st.dTo; }
      else {
        st.dTo = iso(now);
        st.dFrom = q === 'today' ? iso(now) : q === 'month' ? iso(new Date(now.getFullYear(), now.getMonth(), 1)) : iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (+q - 1)));
      }
      liftFile();
      if (mod === 'ftq') { delete st.zero; ftqTablePage = 1; }
      render();
    }));
    app.querySelectorAll('input[data-b]').forEach(i => i.addEventListener('change', async () => { liftFile(); st[i.dataset.b] = i.value; if (mod === 'ftq') { delete st.zero; ftqTablePage = 1; } if (i.dataset.b === 'maxDay') { if (!(+i.value > 0)) delete st.maxDay; saveRolePrefs(); } render(); }));
    app.querySelectorAll('.chip[data-year]').forEach(b => b.addEventListener('click', () => {
      const y = b.dataset.year, cur = new Set(st.years || []);
      liftFile(); cur.has(y) ? cur.delete(y) : cur.add(y);
      st.years = [...cur]; if (mod === 'ftq') { delete st.zero; ftqTablePage = 1; } render();
    }));
    app.querySelectorAll('[data-rtday]').forEach(b => b.addEventListener('click', () => { st.rtDate = b.dataset.rtday; render(); }));
    app.querySelectorAll('.kpi[data-kpi]').forEach(k => k.addEventListener('click', () => showRtDetail(kpiOpen, 'Rework', rtEvents, 'Red Tag Belum Close sampai ' + fmtDate(kpiUpto), ['Close'])));
    const rtd = app.querySelector('#rt-day'); if (rtd) rtd.addEventListener('change', () => { rtDay = rtd.value; render(); });
    app.querySelectorAll('[data-rtst]').forEach(b => b.addEventListener('click', () => showRtDetail(rowsExt, b.dataset.rtst, rtEvents)));
    const rs = app.querySelector('select[data-rtsel]');
    if (rs) rs.addEventListener('change', () => { st.rtDate = rs.value; render(); });
    app.querySelectorAll('.t3-card').forEach(b => b.addEventListener('click', () => showTopDetail(b.dataset.name, Number(b.dataset.rank), rows)));
    if (cfg.top3) app.querySelectorAll('[data-ck]').forEach(el => el.addEventListener('click', () => showTopDetail(el.dataset.cv, 0, rows, el.dataset.ck)));   // klik batang / legenda -> detail urut qty terbanyak
    app.querySelectorAll('[data-pf]').forEach(el => el.addEventListener('change', () => {
      liftFile();
      const v = el.value.trim();
      if (v) { st.problem = v; if (el.dataset.pf === 'x') st.problemX = '1'; else delete st.problemX; }
      else { delete st.problem; delete st.problemX; }
      if (mod === 'ftq') { delete st.zero; ftqTablePage = 1; }
      render();
    }));
    app.querySelectorAll('select[data-f]').forEach(s => s.addEventListener('change', () => { liftFile(); st[s.dataset.f] = s.value; if (mod === 'ftq') { delete st.zero; ftqTablePage = 1; } render(); }));
    { const fb = $('#f-fromfile'), fi = $('#f-fromfile-in');
      if (fb && fi) { fb.addEventListener('click', () => fi.click()); fi.addEventListener('change', () => { const f = fi.files[0]; fi.value = ''; if (f) showOnlyFromFile(f); }); }
      const off = $('#f-onlyoff'); if (off) off.addEventListener('click', showOldData);
      const back = $('#f-onlyback'); if (back) back.addEventListener('click', () => { try { sessionStorage.removeItem(OFFKEY); } catch (e) {} render(); }); }
    { const mo = $('#f-maxoff'); if (mo) mo.addEventListener('click', () => { delete st.maxDay; saveRolePrefs(); render(); });
      const mt = $('#f-maxtoggle'); if (mt) mt.addEventListener('click', () => { maxNoteOpen = !maxNoteOpen; render(); }); }
    $('#f-reset').addEventListener('click', () => { if (mod === 'ftq') { ftqTablePage = 1; Object.keys(st).forEach(k => delete st[k]); st.zero = true; } else { const keep = st.maxDay; Object.keys(st).forEach(k => delete st[k]); if (keep) st.maxDay = keep; } render(); });
    $('#f-refresh').addEventListener('click', onRefreshClick);
    { const b = $('#f-showold'); if (b) b.addEventListener('click', showOldData); }
    const ex = $('#f-export');
    if (ex) ex.addEventListener('click', async () => {
      if (mod === 'ftq') {
        const mode = ($('#f-export-mode') || {}).value || 'all-weekly';
        if (mode === 'by-problem') await exportByProblem(rows);
        else await exportFTQAllWeekly(fullRows);
      } else (mod === 'rt' && !board) ? rtExportDialog(rowsExt, rtEvents, () => exportExcel(mod, rows)) : exportExcel(mod, rows);
    });
    const cl = $('#f-clear');
    if (cl) cl.addEventListener('click', () => {
      if (user.role !== 'input') return;               // lapis 1 (tampilan); lapis 2: verifyEngineering() saat konfirmasi
      if (!rows.length) { toast('Tidak ada data yang tampil pada filter ini.', true); return; }
      confirmClear(rows.length, () => clearView(rows));
    });
    const im = $('#f-import');
    if (im) im.addEventListener('click', () => {
      if (window.QCImport) QCImport.open(mod, () => reload(true));
      else toast('excel-import.js belum terpasang di halaman ini.', true);
    });

    app.querySelectorAll('button[data-edit]').forEach(b => b.addEventListener('click', async () => {
      const row = rows.find(r => String(r._id) === b.dataset.edit);
      if (row && canEdit() && await editRow(mod, row)) await reload(true);
    }));
    bindDelete(rows);
    if (board) drawBoard(rows); else drawGraphs(rows);
    const sc = app.querySelector('.tbl-scroll');
    enableAllDrag();
    freezeCols(app);
    if (sc && keep) { sc.scrollTop = keep[0]; sc.scrollLeft = keep[1]; }
  }

  // Bekukan kolom 1-8 (plus kolom centang bila ada) supaya tetap tampak saat tabel digeser ke kanan.
  // Lebar tiap kolom diukur, lalu dipakai sebagai posisi `left` sticky. Bila kolom beku memakan >65% lebar tabel
  // (layar sempit), jumlah kolom beku dikurangi otomatis agar masih ada ruang untuk menggeser.
  const FREEZE_N = 8;
  function freezeCols(root) {
    (root || document).querySelectorAll('.tbl-scroll').forEach(sc => {
      const tb = sc.querySelector('table'), hr = tb && tb.tHead && tb.tHead.rows[0];
      if (!tb || !hr) return;
      tb.querySelectorAll('.frz').forEach(c => { c.classList.remove('frz', 'frz-last'); c.style.left = ''; });
      const ths = [...hr.cells];
      const hasSel = !!hr.querySelector('input[data-sel-all]');
      const dataN = ths.filter(t => /(^|\s)c-/.test(t.className)).length;
      if (dataN <= FREEZE_N) return;                          // semua kolom muat di 8 kolom: tidak ada yang perlu dibekukan
      const w = ths.map(t => t.getBoundingClientRect().width);
      const limit = sc.clientWidth * 0.65;
      let n = (hasSel ? 1 : 0) + FREEZE_N, tot = 0;
      for (let i = 0; i < n; i++) tot += w[i];
      while (n > 1 && tot > limit) { n--; tot -= w[n]; }
      if (n < 1 || tot > limit) return;
      const lefts = []; let x = 0;
      for (let i = 0; i < n; i++) { lefts.push(x); x += w[i]; }
      [...tb.rows].forEach(r => {
        if (r.cells.length < ths.length) return;              // baris "Tidak ada data" (colspan)
        for (let i = 0; i < n; i++) {
          const c = r.cells[i]; c.classList.add('frz'); c.style.left = lefts[i] + 'px';
          if (i === n - 1) c.classList.add('frz-last');
        }
      });
    });
  }
  window.addEventListener('qc-theme', () => { try { render(); } catch (e) { /* belum siap */ } });   // grafik ikut berganti warna saat tema berubah
  let frzT;
  window.addEventListener('resize', () => { clearTimeout(frzT); frzT = setTimeout(() => freezeCols(document), 150); });

  // ---------- EXCEL + GRAFIK PARETO ----------
  // File .xlsx berisi sheet data (kolom sama dengan tombol Excel) + sheet "Pareto": gambar grafik Pareto
  // (batang qty terbesar -> terkecil + garis kumulatif %) beserta tabel angkanya, untuk Model, Problem, dan Family
  // sesuai filter yang sedang aktif. Gambar digambar sendiri lewat canvas (selalu berlatar putih, tidak terpengaruh tema gelap).
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector('script[src="' + src + '"]')) return res();
      const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => rej(new Error('gagal memuat ' + src)); document.head.appendChild(sc);
    });
  }
  function paretoPNG(title, sub, entries) {
    const top = entries.slice(0, 12);
    if (entries.length > 12) top.push(['Lainnya', entries.slice(12).reduce((a, e) => a + e[1], 0)]);
    const total = entries.reduce((a, e) => a + e[1], 0) || 1;
    const W = 960, H = 480, L = 64, R = 60, T = 72, B = 128, S = 2;
    const cv = document.createElement('canvas'); cv.width = W * S; cv.height = H * S;
    const g = cv.getContext('2d'); g.scale(S, S);
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#1f2937'; g.font = '700 18px Arial'; g.fillText(title, L, 28);
    g.fillStyle = '#6b7280'; g.font = '12px Arial'; g.fillText(sub, L, 48);
    const cw = W - L - R, ch = H - T - B, max = Math.max(...top.map(e => e[1]), 1);
    const pw = Math.pow(10, Math.floor(Math.log10(max))), f = max / pw, mx = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pw;
    g.textBaseline = 'middle'; g.font = '11px Arial';
    for (let i = 0; i <= 5; i++) {                                    // garis bantu + sumbu kiri (qty) & kanan (%)
      const y = T + ch - ch * i / 5;
      g.strokeStyle = '#e5e7eb'; g.lineWidth = 1; g.beginPath(); g.moveTo(L, y); g.lineTo(L + cw, y); g.stroke();
      g.fillStyle = '#6b7280'; g.textAlign = 'right'; g.fillText(String(Math.round(mx * i / 5 * 100) / 100), L - 8, y);
      g.textAlign = 'left'; g.fillText((i * 20) + '%', L + cw + 8, y);
    }
    const n = top.length, slot = cw / n, bw = Math.min(54, slot * 0.62);
    let cum = 0; const pts = [];
    top.forEach(([name, v], i) => {
      const x = L + slot * i + slot / 2, h = ch * v / mx;
      g.fillStyle = '#CD7925'; g.fillRect(x - bw / 2, T + ch - h, bw, h);
      g.fillStyle = '#1f2937'; g.textAlign = 'center'; g.font = '700 11px Arial'; g.fillText(String(v), x, T + ch - h - 9);
      cum += v; pts.push([x, T + ch - ch * cum / total, Math.round(cum / total * 1000) / 10]);
      g.save(); g.translate(x + 4, T + ch + 12); g.rotate(-Math.PI / 5); g.textAlign = 'right'; g.textBaseline = 'middle';
      g.fillStyle = '#374151'; g.font = '11px Arial'; g.fillText(name.length > 22 ? name.slice(0, 21) + '…' : name, 0, 0); g.restore();
    });
    g.strokeStyle = '#2563EB'; g.lineWidth = 2; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
    g.textBaseline = 'middle'; g.textAlign = 'center';
    pts.forEach(([x, y, pc]) => { g.fillStyle = '#2563EB'; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.fill(); g.fillStyle = '#1d4ed8'; g.font = '10px Arial'; g.fillText(pc + '%', x, y - 11); });
    g.fillStyle = '#6b7280'; g.font = '11px Arial'; g.textAlign = 'left'; g.fillText('Qty', 8, T - 12); g.textAlign = 'right'; g.fillText('Kumulatif %', W - 8, T - 12);
    return cv.toDataURL('image/png');
  }
  // FTQ: ekspor seluruh histori tanpa filter dalam satu sheet + grafik jumlah defect per minggu.
  async function exportFTQAllWeekly(list) {
    if (!list || !list.length) { toast('Belum ada data FTQ untuk diekspor.', true); return; }
    toast('Menyiapkan Excel keseluruhan + grafik mingguan…');
    try {
      await loadScript('https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js');
      const cols = xlColumns('ftq');
      const val = (c, r) => {
        let v = r[c.k] ?? '';
        if (c.k === 'serial' && String(v).trim() === '') v = 'N/A';
        if (c.k === 'shift') { const m = /^Shift\s+(\d+)$/i.exec(String(v)); if (m) v = Number(m[1]); }
        return v;
      };
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('FTQ Keseluruhan');
      const header = ws.addRow(cols.map(c => c.h));
      header.font = { bold: true, color: { argb: 'FF1F2937' } };
      header.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCE7CF' } }; });
      list.slice().sort((a,b) => String(a.date || '').localeCompare(String(b.date || ''))).forEach(r => ws.addRow(cols.map(c => val(c,r))));
      ws.columns.forEach((c,i) => { c.width = Math.min(36, Math.max(10, String(cols[i].h).length + 2)); });
      ws.views = [{ state: 'frozen', ySplit: 1 }];

      // ISO week grouping: total Qty defect per week, independent from dashboard filters.
      const weekMap = new Map();
      const isoWeek = value => {
        const d = new Date(String(value).slice(0,10) + 'T00:00:00');
        if (Number.isNaN(d.getTime())) return null;
        const u = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
        const day = u.getUTCDay() || 7; u.setUTCDate(u.getUTCDate() + 4 - day);
        const yearStart = new Date(Date.UTC(u.getUTCFullYear(),0,1));
        const week = Math.ceil((((u - yearStart) / 86400000) + 1) / 7);
        return { key: u.getUTCFullYear() + '-W' + String(week).padStart(2,'0'), label: 'Minggu ' + week + ' (' + u.getUTCFullYear() + ')' };
      };
      list.forEach(r => { const w = isoWeek(r.date); if (!w) return; const x = weekMap.get(w.key) || { label: w.label, qty: 0 }; x.qty += Number(r.qty) || 0; weekMap.set(w.key,x); });
      const weeks = [...weekMap.entries()].sort((a,b) => a[0].localeCompare(b[0])).map(x => x[1]);
      const startCol = cols.length + 2;
      ws.getCell(1,startCol).value = 'JUMLAH DEFECT PER MINGGU';
      ws.getCell(1,startCol).font = { bold: true, size: 14 };
      ws.getCell(3,startCol).value = 'Periode'; ws.getCell(3,startCol+1).value = 'Jumlah Defect';
      [startCol,startCol+1].forEach(c => { ws.getCell(3,c).font = { bold: true }; ws.getCell(3,c).fill = { type:'pattern',pattern:'solid',fgColor:{argb:'FFFCE7CF'} }; });
      weeks.forEach((w,i) => { ws.getCell(4+i,startCol).value = w.label; ws.getCell(4+i,startCol+1).value = w.qty; });
      ws.getColumn(startCol).width = 24; ws.getColumn(startCol+1).width = 18;

      // Buat grafik PNG dari data mingguan dan tempel pada sheet yang sama.
      if (weeks.length && document.createElement('canvas').getContext) {
        const cv = document.createElement('canvas'); cv.width = 1200; cv.height = 560;
        const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0,0,cv.width,cv.height);
        g.fillStyle = '#1f2937'; g.font = 'bold 26px Arial'; g.fillText('Jumlah Defect per Minggu', 60, 42);
        const L=70,R=35,T=85,B=135,W=cv.width-L-R,H=cv.height-T-B;
        const max=Math.max(1,...weeks.map(x=>x.qty));
        g.strokeStyle='#e5e7eb'; g.fillStyle='#64748b'; g.font='14px Arial';
        for(let i=0;i<=5;i++){const y=T+H-H*i/5;g.beginPath();g.moveTo(L,y);g.lineTo(L+W,y);g.stroke();g.textAlign='right';g.fillText(String(Math.round(max*i/5)),L-10,y+4);}
        const slot=W/weeks.length,bw=Math.max(4,Math.min(38,slot*.62));
        weeks.forEach((w,i)=>{const x=L+slot*i+slot/2,h=H*w.qty/max;g.fillStyle='#5BB8F0';g.fillRect(x-bw/2,T+H-h,bw,h);g.fillStyle='#1f2937';g.textAlign='center';g.font='12px Arial';g.fillText(String(w.qty),x,T+H-h-8);g.save();g.translate(x+4,T+H+14);g.rotate(-Math.PI/4);g.textAlign='right';g.fillText(w.label,0,0);g.restore();});
        const img=wb.addImage({base64:cv.toDataURL('image/png'),extension:'png'});
        ws.addImage(img,{tl:{col:startCol-1,row:weeks.length+6},ext:{width:960,height:448}});
      }
      const buf=await wb.xlsx.writeBuffer();
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([buf],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      a.download='FTQ_Keseluruhan_Grafik_Mingguan_'+today()+'.xlsx';a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      toast('Excel FTQ keseluruhan + grafik mingguan berhasil diunduh ✔');
    } catch(e) { console.error(e); toast('Ekspor FTQ gagal: '+(e.message||e),true); }
  }

  // ---------- EXCEL PER PROBLEM (semua menu) ----------
  // Sheet 1 = data sesuai filter aktif; sheet "Grafik Mingguan" = jumlah Qty per minggu pada periode/filter aktif; lalu satu sheet per problem (maks. 25 terbesar).
  async function exportByProblem(list) {
    if (!list.length) { toast('Tidak ada data untuk diexport.', true); return; }
    toast('Menyiapkan Excel per Problem…');
    try { await loadScript('https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js'); }
    catch (e) { toast('Library ExcelJS tidak bisa dimuat (offline?). Gunakan tombol Excel biasa.', true); return; }
    decorate(list);
    const cols = xlColumns(mod);
    const val = (c, r) => {
      let v = r[c.k] ?? '';
      if (mod === 'ftq' && c.k === 'serial' && String(v).trim() === '') v = 'N/A';
      if (mod === 'ftq' && c.k === 'shift') { const m = /^Shift\s+(\d+)$/i.exec(String(v)); if (m) v = Number(m[1]); }
      return v;
    };
    const hasQty = !!cfg.fields.find(f => f.k === 'qty');
    const wt = r => hasQty ? (Number(r.qty) || 0) : 1;
    const head = ws => { const hr = ws.addRow(cols.map(c => c.h)); hr.font = { bold: true }; hr.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCE7CF' } }; }); ws.views = [{ state: 'frozen', ySplit: 1 }]; ws.columns.forEach((c, i) => { c.width = Math.min(42, Math.max(10, String(cols[i].h).length + 2)); }); };
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(cfg.name); head(ws);
    list.forEach(r => ws.addRow(cols.map(c => val(c, r))));

    const groups = new Map();                                   // problem -> {rows, qty}
    list.forEach(r => { const vs = probVals(r); (vs.length ? vs : ['(tanpa problem)']).forEach(k => { const g = groups.get(k) || { rows: [], qty: 0 }; g.rows.push(r); g.qty += wt(r); groups.set(k, g); }); });
    const entries = [...groups].map(([k, g]) => [k, g.qty]).sort((a, b) => b[1] - a[1]);
    const tot = entries.reduce((a, e) => a + e[1], 0) || 1;
    const dates = list.map(r => String(r.date || '').slice(0, 10)).filter(Boolean).sort();
    const period = dates.length ? dates[0] + ' s/d ' + dates[dates.length - 1] : '';
    // Grafik ekspor mengikuti rentang/filter aktif dan menjumlahkan Qty per minggu.
    const weekly = new Map();
    const getWeek = value => {
      const d = new Date(String(value).slice(0,10) + 'T00:00:00'); if (Number.isNaN(d.getTime())) return null;
      const u = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = u.getUTCDay() || 7; u.setUTCDate(u.getUTCDate() + 4 - day);
      const start = new Date(Date.UTC(u.getUTCFullYear(),0,1)); const no = Math.ceil((((u-start)/86400000)+1)/7);
      return { key: u.getUTCFullYear() + '-W' + String(no).padStart(2,'0'), label: 'Minggu ' + no + ' (' + u.getUTCFullYear() + ')' };
    };
    list.forEach(r => { const w = getWeek(r.date); if (!w) return; const v = weekly.get(w.key) || { label:w.label, qty:0 }; v.qty += Number(r.qty)||0; weekly.set(w.key,v); });
    const weeks = [...weekly.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(x=>x[1]);
    const wp = wb.addWorksheet('Grafik Mingguan');
    wp.columns = [{ width: 28 }, { width: 18 }];
    wp.getCell(1,1).value = 'Jumlah Defect per Minggu'; wp.getCell(1,1).font = { bold:true, size:16 };
    wp.getCell(3,1).value = 'Periode'; wp.getCell(3,2).value = 'Jumlah Defect';
    [1,2].forEach(c => { wp.getCell(3,c).font={bold:true}; wp.getCell(3,c).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFCE7CF'}}; });
    weeks.forEach((w,i)=>{wp.getCell(4+i,1).value=w.label;wp.getCell(4+i,2).value=w.qty;});
    if (weeks.length) {
      const cv=document.createElement('canvas'); cv.width=1100; cv.height=500; const g=cv.getContext('2d');
      g.fillStyle='#fff';g.fillRect(0,0,cv.width,cv.height);g.fillStyle='#1f2937';g.font='bold 24px Arial';g.fillText('Jumlah Defect per Minggu · '+period,55,38);
      const L=65,R=30,T=75,B=125,W=cv.width-L-R,H=cv.height-T-B,max=Math.max(1,...weeks.map(x=>x.qty));
      for(let i=0;i<=5;i++){const y=T+H-H*i/5;g.strokeStyle='#e5e7eb';g.beginPath();g.moveTo(L,y);g.lineTo(L+W,y);g.stroke();g.fillStyle='#64748b';g.font='12px Arial';g.textAlign='right';g.fillText(String(Math.round(max*i/5)),L-8,y+4);}
      const slot=W/weeks.length,bw=Math.max(4,Math.min(36,slot*.6));weeks.forEach((w,i)=>{const x=L+slot*i+slot/2,h=H*w.qty/max;g.fillStyle='#5BB8F0';g.fillRect(x-bw/2,T+H-h,bw,h);g.fillStyle='#1f2937';g.textAlign='center';g.font='12px Arial';g.fillText(String(w.qty),x,T+H-h-7);g.save();g.translate(x+3,T+H+12);g.rotate(-Math.PI/4);g.textAlign='right';g.fillText(w.label,0,0);g.restore();});
      const image=wb.addImage({base64:cv.toDataURL('image/png'),extension:'png'});wp.addImage(image,{tl:{col:3,row:0},ext:{width:880,height:400}});
    }
    const used = new Set(['data', 'grafik mingguan', cfg.name.toLowerCase()]);
    entries.slice(0, 25).forEach(([k], i) => {
      let nm = String(k).replace(/[\\\/?*\[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28) || 'Problem';
      nm = (i + 1) + '. ' + nm;
      while (used.has(nm.toLowerCase())) nm += '_';
      used.add(nm.toLowerCase());
      const w = wb.addWorksheet(nm.slice(0, 31)); head(w);
      groups.get(k).rows.forEach(r => w.addRow(cols.map(c => val(c, r))));
    });
    const buf = await wb.xlsx.writeBuffer();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = cfg.name.replace(/\s+/g, '_') + '_per_Problem_' + today() + '.xlsx';
    a.click();
    toast('Excel per Problem diunduh ✔' + (entries.length > 25 ? ' (25 problem terbesar punya sheet sendiri)' : ''));
  }
  // Daftar/tabel bisa di-drag (klik tahan lalu tarik) ke segala arah, selain scroll mouse/trackpad/sentuh biasa
  function enableDragScroll(el) {
    if (el._drag) return; el._drag = true;
    let down = false, moved = false, sx = 0, sy = 0, sl = 0, st0 = 0;
    el.addEventListener('mousedown', e => {
      if (e.button !== 0 || e.target.closest('input,button:not(.t3-card),select,a,label,.chip')) return;
      down = true; moved = false; sx = e.clientX; sy = e.clientY; sl = el.scrollLeft; st0 = el.scrollTop;
    });
    window.addEventListener('mousemove', e => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      moved = true; el.classList.add('dragging');
      el.scrollLeft = sl - dx; el.scrollTop = st0 - dy;
    });
    window.addEventListener('mouseup', () => { down = false; el.classList.remove('dragging'); setTimeout(() => { moved = false; }, 0); });
    el.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);   // selesai drag bukan klik
  }
  const enableAllDrag = root => (root || app).querySelectorAll('.dscroll').forEach(enableDragScroll);

  function bindDelete(rows) {
    const btn = $('#f-delsel');
    if (!btn) return;
    const ids = new Set(rows.map(r => String(r._id)));
    [...sel].forEach(i => { if (!ids.has(String(i))) sel.delete(i); });          // buang pilihan yang sudah tidak tampil
    const boxes = [...app.querySelectorAll('input[data-sel]')];
    const all = app.querySelector('input[data-sel-all]');
    const sync = () => {
      btn.textContent = 'Hapus Terpilih (' + sel.size + ')';
      btn.disabled = sel.size === 0;
      if (all) all.checked = boxes.length > 0 && boxes.every(b => b.checked);
    };
    boxes.forEach(b => {
      b.checked = sel.has(b.dataset.sel);
      b.addEventListener('change', () => { b.checked ? sel.add(b.dataset.sel) : sel.delete(b.dataset.sel); sync(); });
    });
    if (all) all.addEventListener('change', () => {
      boxes.forEach(b => { b.checked = all.checked; all.checked ? sel.add(b.dataset.sel) : sel.delete(b.dataset.sel); });
      sync();
    });
    sync();
    btn.addEventListener('click', async () => {
      if (!canDelete()) return;
      const chosen = rows.filter(r => sel.has(String(r._id)));
      if (!chosen.length) return;
      if (!canPermDelete()) { adminDeleteNotice(); return; }   // Admin: hanya peringatan, harus konfirmasi Engineering
      if (!(await confirmDelete(mod, chosen))) return;
      btn.disabled = true; btn.textContent = 'Menghapus…';
      const { deleted, error } = await deleteRows(mod, chosen.map(r => r._id));
      sel.clear();
      if (error) toast(error.message, true);
      else toast(deleted + ' baris ' + cfg.name + ' dihapus dari database ✔');
      await refresh();
    });
  }

  /* ---------- GRAFIK (Chart.js) ---------- */

  /* ---------- Warna, label angka & legenda ---------- */
  // Palet cerah (bukan gelap, bukan putih, tidak sama dengan oranye logo #CD7925)
  const PIE = ['#5BB8F0', '#7BD389', '#B39DDB', '#F7D154', '#FF8A80', '#4DD0C4', '#F48FB1', '#A5D6A7', '#90CAF9', '#FFCC80', '#C5E17A', '#CE93D8'];
  const pieColor = i => (i < PIE.length ? PIE[i] : 'hsl(' + ((i * 47) % 360) + ' 55% 52%)');
  const legendHTML = (labels, data, ck) => labels.map((l, i) => `<div title="${esc(l)}"${ck ? ` data-ck="${esc(ck)}" data-cv="${esc(l)}"` : ''}><i style="background:${pieColor(i)}"></i><span>${esc(l)}</span><b>${data[i]}</b></div>`).join('');

  // Plugin kecil: menulis angka di atas batang / titik garis / persen di irisan pie
  const valueLabels = {
    id: 'valueLabels',
    afterDatasetsDraw(chart) {
      const ctx = chart.ctx, type = chart.config.type, horiz = chart.options.indexAxis === 'y';
      ctx.save();
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      chart.data.datasets.forEach((ds, di) => {
        const meta = chart.getDatasetMeta(di);
        const tot = ds.data.reduce((a, b) => a + (Number(b) || 0), 0) || 1;
        meta.data.forEach((el, i) => {
          const v = ds.data[i];
          if (v == null) return;
          if (type === 'pie' || type === 'doughnut') {
            const pct = v / tot * 100;
            if (pct < 6) return;
            const pos = el.tooltipPosition();
            ctx.textAlign = 'center'; ctx.fillStyle = '#1f2937';
            ctx.fillText(Math.round(pct) + '%', pos.x, pos.y);
          } else if (horiz) {
            ctx.textAlign = 'left'; ctx.fillStyle = '#374151'; ctx.fillText(v, el.x + 5, el.y);
          } else {
            ctx.textAlign = 'center'; ctx.fillStyle = '#374151'; ctx.fillText(v, el.x, el.y - 10);
          }
        });
      });
      ctx.restore();
    }
  };

  /* ---------- Top 3 (FTQ) ---------- */
  function topList(rows) {
    const t = cfg.top3, m = {};
    rows.forEach(r => { const k = r[t.k]; if (k) m[k] = (m[k] || 0) + (t.sum ? (Number(r[t.sum]) || 0) : 1); });
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }
  function top3Cards(rows) {
    // Batas Defect / Hari MATI: "Others" ikut peringkat Top 3 seperti problem lain.
    // Batas Defect / Hari AKTIF: "Others" (kategori penampung) tidak ikut peringkat.
    // Angka Others tetap ditampilkan apa adanya di baris bawah kartu (bisa diklik untuk detail) dan persentase tetap dihitung dari TOTAL defect.
    const isOth = k => /^others?$/i.test(String(k).trim());
    const all3 = topList(rows), total = all3.reduce((a, e) => a + e[1], 0) || 1;
    const skipOth = +st.maxDay > 0;
    const list = skipOth ? all3.filter(e => !isOth(e[0])) : all3, top = list.slice(0, 3);
    const othQty = all3.filter(e => isOth(e[0])).reduce((a, e) => a + e[1], 0);
    const othName = (all3.find(e => isOth(e[0])) || ['Others'])[0];
    const colors = ['#FF8A80', '#FFC15E', '#F7D154'];
    const body = top.length ? top.map(([k, v], i) => `<button type="button" class="t3-card" data-name="${esc(k)}" data-rank="${i + 1}" title="Klik untuk melihat detail">
        <span class="rk">TOP ${i + 1}</span><div class="nm">${esc(k)}</div>
        <div class="q">${v}<small>pcs · ${(v / total * 100).toFixed(1)}% dari total defect</small></div>
        <div class="tr"><div style="width:${(v / top[0][1] * 100).toFixed(1)}%;background:${colors[i]}"></div></div>
        <div class="go">Klik untuk detail ›</div></button>`).join('') : '<div class="empty">Tidak ada data</div>';
    const oth = skipOth && othQty ? `<div class="t3-oth" data-ck="${esc(cfg.top3.k)}" data-cv="${esc(othName)}" title="Klik untuk melihat detail Others">Others (kategori penampung, tidak ikut peringkat): <b>${othQty}</b> pcs · ${(othQty / total * 100).toFixed(1)}% dari total defect · klik untuk detail ›</div>` : '';
    return `<div class="chart" style="margin-bottom:24px;min-height:0"><h4>${esc(cfg.top3.t)} <span class="hint">· klik salah satu untuk melihat detailnya</span></h4><div class="t3-grid">${body}</div>${oth}</div>`;
  }
  function showTopDetail(name, rank, rows, field, tag) {
    const t = field ? Object.assign({}, cfg.top3, { k: field }) : cfg.top3;   // field = kolom yang diklik (Model / Problem / Family / Position)
    const oth = t.k === cfg.top3.k && /^others?$/i.test(String(name).trim());   // 'Other' & 'Others' dianggap satu kategori
    const mine = rows.filter(r => [].concat(r[t.k] ?? []).some(v => oth ? /^others?$/i.test(String(v).trim()) : v === name))
      .sort((a, b) => t.sum ? (Number(b[t.sum]) || 0) - (Number(a[t.sum]) || 0) : 0);   // daftar kejadian urut dari qty terbanyak
    const tagText = tag || (field ? String(((cfg.fields.find(f => f.k === field) || {}).label || field)).toUpperCase() : 'TOP ' + rank);
    const totalAll = rows.reduce((a, r) => a + (t.sum ? (Number(r[t.sum]) || 0) : 1), 0) || 1;
    const qty = mine.reduce((a, r) => a + (t.sum ? (Number(r[t.sum]) || 0) : 1), 0);
    const dates = mine.map(r => r.date).sort();
    // Grafik rincian di jendela detail: Problem / Model / Family (selain yang diklik). Batangnya bisa diklik untuk menyaring daftar.
    const qtyOf = r => t.sum ? (Number(r[t.sum]) || 0) : 1;
    const DIMS = [
      { id: 'problem', t: 'Problem', f: r => r.problem },
      { id: 'model',   t: 'Model',   f: r => r.model },
      { id: 'family',  t: 'Family',  f: r => r.family },
      { id: 'combo',   t: 'Model + Family', f: r => r.model && r.family ? r.model + ' · ' + r.family : '' }
    ].filter(d => d.id !== t.k && !(d.id === 'combo' && (t.k === 'model' || t.k === 'family')));
    const picked = {};   // id grafik -> nilai yang dipilih
    const match = (r, skip) => DIMS.every(d => d.id === skip || !(d.id in picked) || String(d.f(r)) === picked[d.id]);
    const cols = [{ k: 'date', l: 'Date', t: 'date' }, { k: 'problem', l: 'Problem' }, { k: 'model', l: 'Model' }, { k: 'family', l: 'Family' }, { k: 'subfamily', l: 'Sub Family' }, { k: 'qty', l: 'Qty', t: 'num' }, { k: 'serial', l: 'No. Serial' }, { k: 'pn', l: 'P/N' }, { k: 'shift', l: 'Shift' }, { k: 'desc', l: 'Problem Description' }, { k: 'area', l: 'Area' }, { k: 'posisi', l: 'Position' }, { k: '_rw', l: 'Rework', t: 'rw' }]
      .filter(c => c.t === 'rw' || mine.some(r => r[c.k] !== undefined && r[c.k] !== ''));
    const graphsHTML = () => DIMS.map(d => {
      const m = new Map(); mine.filter(r => match(r, d.id)).forEach(r => { const v = d.f(r); if (v) m.set(String(v), (m.get(String(v)) || 0) + qtyOf(r)); });
      const arr = [...m.entries()].sort((a, b) => b[1] - a[1]), max = arr.length ? arr[0][1] || 1 : 1;
      return `<div class="chart"><h4>Per ${d.t} <span class="hint">· ${arr.length} item</span></h4><div class="bars-scroll dscroll">${arr.map(([x, v], i) =>
        `<div class="bar-row click${picked[d.id] === x ? ' sel' : ''}" data-dim="${d.id}" data-val="${esc(x)}" role="button" tabindex="0"><div class="lab" title="${esc(x)}">${esc(x)}</div><div class="track"><div class="fill" style="width:${(v / max * 100).toFixed(1)}%;background:${COLORS[i % COLORS.length]}"></div></div><div class="num">${v}</div></div>`).join('') || '<div class="empty">Tidak ada data</div>'}</div></div>`;
    }).join('');
    const listHTML = () => {
      const list = mine.filter(r => match(r)), q = list.reduce((a, r) => a + qtyOf(r), 0);
      const sel = DIMS.filter(d => d.id in picked).map(d => `${d.t}: ${picked[d.id]}`).join(' · ');
      return `<div class="head">Daftar ${esc(sel || name)} — ${q} pcs (${list.length} baris)${sel ? '<button type="button" class="btn" data-dt="all">Tampilkan semua</button>' : ''}<small>geser / drag untuk melihat semua</small></div>${renderTable({ cols }, list)}`;
    };
    const ov = document.createElement('div');
    ov.className = 'cd-overlay';
    ov.innerHTML = `<div class="dt-box" role="dialog" aria-modal="true">
      <div style="display:flex;align-items:center;gap:12px"><span style="font-size:11px;font-weight:700;padding:3px 9px;border-radius:20px;background:var(--soft);color:var(--accent-d)">${esc(tagText)}</span>
        <h3 style="font-size:22px;margin:0">${esc(name)}</h3><button type="button" class="btn" data-dt="x" style="margin-left:auto">Tutup ✕</button></div>
      <div class="dt-stats"><div><b>${qty}</b><span>Total Qty (pcs)</span></div><div><b>${mine.length}</b><span>Jumlah kejadian</span></div>
        <div><b>${(qty / totalAll * 100).toFixed(1)}%</b><span>Dari total defect</span></div><div><b style="font-size:15px;padding-top:6px">${dates.length ? esc(dates[0]) + ' → ' + esc(dates[dates.length - 1]) : '-'}</b><span>Periode kejadian</span></div></div>
      <div class="dt-hint">Klik batang untuk melihat daftar pcs dan serialnya.</div>
      <div class="dt-grid"></div>
      <div class="tbl-card"></div></div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    ov.querySelector('[data-dt="x"]').addEventListener('click', close);
    document.body.appendChild(ov);
    const grid = ov.querySelector('.dt-grid'), card = ov.querySelector('.tbl-card');
    const paint = () => {
      grid.innerHTML = graphsHTML();
      card.innerHTML = listHTML();
      card.querySelectorAll('.tbl-scroll').forEach(e => e.classList.add('dscroll', 'dt-tbl'));
      enableAllDrag(ov);
      freezeCols(ov);
    };
    const pick = el => {
      const d = el.dataset.dim, v = el.dataset.val;
      if (picked[d] === v) delete picked[d]; else picked[d] = v;   // klik lagi = batal
      paint();
    };
    grid.addEventListener('click', e => { const el = e.target.closest('[data-dim]'); if (el) pick(el); });
    grid.addEventListener('keydown', e => { const el = e.target.closest('[data-dim]'); if (el && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(el); } });
    card.addEventListener('click', e => { if (e.target.closest('[data-dt="all"]')) { Object.keys(picked).forEach(k => delete picked[k]); paint(); } });
    paint();
  }

  /* ---------- Rework FTQ: klik kolom Rework pada defect -> tanggal, jumlah, dan siapa yang rework ---------- */
  function openRework(id) {
    const row = all.find(r => String(r._id) === String(id));
    if (!row) return;
    const canAdd = !!perm.input;
    const ov = document.createElement('div');
    ov.className = 'cd-overlay';
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    document.body.appendChild(ov);
    const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    let lastName = ''; try { lastName = localStorage.getItem('qc_rework_nama') || ''; } catch (e) {}

    function paint() {
      const cur = all.find(r => String(r._id) === String(id)) || row;
      const list = rwAll.filter(x => String(x.ftq_id) === String(id));
      const q = Number(cur.qty) || 0, done = list.reduce((a, x) => a + (Number(x.qty) || 0), 0), sisa = Math.max(0, q - done);
      const docs = cur._rwdocs || [];
      const status = done >= q ? 'Selesai' : done > 0 ? 'Sebagian' : docs.length ? 'Sudah dirework (dokumen)' : 'Belum rework';
      const names = [...new Set(rwAll.map(x => x.nama).filter(Boolean))];
      const info = [['Tanggal defect', cur.date], ['Model', cur.model], ['Family', cur.family], ['P/N', cur.pn], ['Problem', cur.problem], ['Deskripsi', cur.desc], ['Area', cur.area], ['Position', cur.posisi], ['No. Serial', cur.serial]]
        .filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('');
      const rwRows = list.map(x => `<tr><td class="mono">${esc(x.date)}</td><td class="mono">${esc(x.qty)}</td><td>${esc(x.nama)}</td><td>${esc(x.catatan || '')}</td>${canDelete() ? `<td><button type="button" class="btn danger" style="padding:4px 10px" data-rwdel="${esc(x.id)}">Hapus</button></td>` : ''}</tr>`).join('');
      ov.innerHTML = `<div class="rw-box" role="dialog" aria-modal="true">
        <div style="display:flex;align-items:center;gap:12px"><h3 style="font-size:20px;margin:0">Rework Defect: ${esc(cur.problem)}</h3>
          <span class="rw-btn ${done >= q || (!done && docs.length) ? 'rw-done' : done > 0 ? 'rw-part' : 'rw-none'}" style="margin-left:6px">${status}</span>
          <button type="button" class="btn" data-rw-x style="margin-left:auto">Tutup ✕</button></div>
        <div class="rw-info">${info}<div><span>Qty defect</span><b>${q} pcs</b></div></div>
        <div style="font-size:13px"><b>${done}</b> dari <b>${q}</b> pcs sudah di-rework · sisa <b>${sisa}</b> pcs</div>
        <div class="rw-prog"><div style="width:${q ? Math.min(100, done / q * 100).toFixed(1) : 0}%"></div></div>
        ${rwErr ? `<div class="clear-banner" style="margin-top:12px">Tabel rework belum ada di database. Jalankan <b>supabase/15-ftq-rework.sql</b> di Supabase (SQL Editor), lalu refresh halaman.</div>` : `
        <div class="rw-sec"><h4>Riwayat rework (${list.length})</h4>
          <div class="tbl-scroll" style="max-height:240px;overflow:auto"><table><thead><tr><th>Tanggal Rework</th><th>Qty</th><th>Rework oleh</th><th>Catatan</th>${canDelete() ? '<th>Aksi</th>' : ''}</tr></thead>
          <tbody>${rwRows || `<tr><td colspan="5" class="empty" style="text-align:center;padding:18px">Belum ada rework untuk defect ini.</td></tr>`}</tbody></table></div></div>
        <div class="rw-sec"><h4>Dokumen rework dari file upload (${docs.length})</h4>
          <div class="tbl-scroll" style="max-height:200px;overflow:auto"><table><thead><tr><th>No. Doc</th><th>Date</th><th>Content Rework</th><th>Project</th><th>Family</th></tr></thead>
          <tbody>${docs.map(d => `<tr><td class="mono">${esc(d.no)}</td><td class="mono">${esc(d.date)}</td><td>${esc(d.content)}</td><td>${esc(d.project)}</td><td>${esc(d.family)}</td></tr>`).join('') || `<tr><td colspan="5" class="empty" style="text-align:center;padding:14px">Tidak ada dokumen rework yang cocok (Project, Family, Content).</td></tr>`}</tbody></table></div>
          <div style="font-size:12px;color:var(--muted);margin-top:6px">Dicocokkan dari Project = Model, Family, dan Content tanpa serial.</div></div>
        ${canAdd ? (sisa > 0 ? `<div class="rw-sec"><h4>Tambah rework</h4>
          <div class="rw-form">
            <label>Tanggal rework<input type="date" id="rw-date" value="${today()}"></label>
            <label>Qty (maks ${sisa})<input type="number" id="rw-qty" min="1" max="${sisa}" value="${sisa}"></label>
            <label>Rework oleh<input type="text" id="rw-nama" list="rw-names" placeholder="Nama operator" value="${esc(lastName)}"><datalist id="rw-names">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
            <label>Catatan (opsional)<input type="text" id="rw-cat"></label>
            <button type="button" class="btn accent" id="rw-save">Simpan rework</button></div></div>`
          : `<div class="note" style="margin-top:12px;font-size:13px;color:var(--muted)">Seluruh qty defect ini sudah di-rework.</div>`)
          : `<div class="note" style="margin-top:12px;font-size:13px;color:var(--muted)">Hanya Admin dan Engineering yang dapat menambah data rework.</div>`}`}
      </div>`;
      ov.querySelector('[data-rw-x]').addEventListener('click', close);
      const sv = ov.querySelector('#rw-save');
      if (sv) sv.addEventListener('click', async () => {
        const date = ov.querySelector('#rw-date').value, qty = parseInt(ov.querySelector('#rw-qty').value, 10), nama = ov.querySelector('#rw-nama').value.trim(), catatan = ov.querySelector('#rw-cat').value.trim();
        if (!date) return toast('Isi tanggal rework.', true);
        if (!Number.isFinite(qty) || qty < 1) return toast('Qty rework minimal 1.', true);
        if (qty > sisa) return toast('Qty rework melebihi sisa defect (' + sisa + ' pcs).', true);
        if (!nama) return toast('Isi nama yang melakukan rework.', true);
        sv.disabled = true;
        const err = await addRework({ ftq_id: id, date, qty, nama, catatan });
        sv.disabled = false;
        if (err) return toast('Gagal menyimpan rework: ' + err.message, true);
        try { localStorage.setItem('qc_rework_nama', nama); } catch (e) {}
        lastName = nama;
        toast('Rework tersimpan ✔');
        await syncRework();
        paint();
      });
      ov.querySelectorAll('[data-rwdel]').forEach(b => b.addEventListener('click', async () => {
        if (!canPermDelete()) { adminDeleteNotice(); return; }
        if (!confirm('Hapus catatan rework ini secara permanen?')) return;
        const err = await deleteRework(b.dataset.rwdel);
        if (err) return toast('Gagal menghapus: ' + err.message, true);
        toast('Rework dihapus.');
        await syncRework();
        paint();
      }));
    }
    paint();
  }
  // Muat ulang data rework saja, lalu gambar ulang tabel di belakang dialog
  async function syncRework() {
    const rw = await loadRework();
    rwAll = rw.rows; rwErr = rw.error;
    attachRework(all, rwAll); attachRwDocs(all, rwDocs);
    sig = '';
    render();
  }
  if (mod === 'ftq') document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('button[data-rw]');
    if (b) { const row = (typeof all !== 'undefined' ? all : []).find(r => String(r._id) === String(b.dataset.rw)); if (!row || isMissingDefect(row)) openRework(b.dataset.rw); }
  });

  /* Popup detail Ringkasan Close Date (SCAR) */
  function showCloseDetail(d) {
    const ov = document.createElement('div');
    ov.className = 'cd-overlay';
    ov.innerHTML = `<div class="dt-box" role="dialog" aria-modal="true">
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:6px"><h3 style="font-size:20px;margin:0">${esc(d.t)}</h3>
        <button type="button" class="btn" data-dt="x" style="margin-left:auto">Tutup ✕</button></div>
      <div style="color:var(--muted);font-size:13px;margin-bottom:14px"><b>${d.list.length}</b> SCAR${d.n ? ' · ' + esc(d.n) : ''}</div>
      ${d.list.length ? renderTable({ cols: d.cols }, d.list) : '<div class="empty" style="padding:24px;text-align:center">Tidak ada data.</div>'}</div>`;
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    ov.querySelector('[data-dt="x"]').addEventListener('click', close);
    document.body.appendChild(ov);
    ov.querySelectorAll('.tbl-scroll').forEach(e => { e.classList.add('dt-tbl'); e.style.maxHeight = '62vh'; });
    enableAllDrag(ov);
    freezeCols(ov);
  }

  /* ---------- Board SCAR (sesuai tampilan Power BI) ---------- */
  function drawBoard(rows) {
    gcharts.forEach(c => c.destroy());
    gcharts = [];
    if (!window.Chart) { app.querySelectorAll('.board canvas').forEach(c => { c.parentElement.innerHTML = '<div class="empty">Chart.js tidak termuat.</div>'; }); return; }
    const dk = document.documentElement.getAttribute('data-theme') === 'dark';
    Chart.defaults.color = dk ? '#c3cad5' : '#4b5563';
    Chart.defaults.borderColor = dk ? '#2e3642' : '#eceff3';
    Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
    const BL = '(blank)';
    const count = fn => { const m = new Map(); rows.forEach(r => { const k = fn(r) || BL; m.set(k, (m.get(k) || 0) + 1); }); return [...m.entries()]; };
    const byLabel = a => a.sort((x, y) => (x[0] === BL ? -1 : y[0] === BL ? 1 : String(x[0]).localeCompare(String(y[0]), undefined, { numeric: true })));
    const byCount = a => a.sort((x, y) => y[1] - x[1]);
    const short = (t, n) => (String(t).length > n ? String(t).slice(0, n - 1) + '…' : t);
    const mk = (id, type, entries, color, extra) => {
      const el = $('#' + id); if (!el) return null;
      const c = new Chart(el, {
        type, plugins: [valueLabels],
        data: { labels: entries.map(e => e[0]), datasets: [Object.assign({ data: entries.map(e => e[1]) }, color)] },
        options: Object.assign({ responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }, extra || {})
      });
      gcharts.push(c); return c;
    };
    const barScales = { x: { grid: { display: false }, ticks: { callback(v) { return short(this.getLabelForValue(v), 12); } } }, y: { beginAtZero: true, grace: '12%', ticks: { precision: 0 } } };

    // 1) Model (pie + legenda yang bisa di-scroll)
    const model = byCount(count(r => r.model));
    mk('b-model', 'pie', model, { backgroundColor: model.map((e, i) => pieColor(i)), borderColor: '#ffffff', borderWidth: 1 });
    $('#b-model-lg').innerHTML = legendHTML(model.map(e => e[0]), model.map(e => e[1]));
    // 2) Family (kolom merah)
    mk('b-family', 'bar', byLabel(count(r => r.family)), { backgroundColor: '#FF8A80', maxBarThickness: 36 }, { scales: barScales });
    // 3) Month (batang horizontal, Jan di bawah)
    const mc = Array(12).fill(0); rows.forEach(r => { const m = +r.date.slice(5, 7); if (m) mc[m - 1]++; });
    mk('b-month', 'bar', MONTHS.map((m, i) => [m.slice(0, 3), mc[i]]).reverse(), { backgroundColor: '#90CAF9', maxBarThickness: 16 },
      { indexAxis: 'y', scales: { x: { beginAtZero: true, grace: '12%', ticks: { precision: 0 } }, y: { grid: { display: false } } } });
    // 4) Scar Level (kolom)
    mk('b-level', 'bar', byLabel(count(r => r.level)), { backgroundColor: '#90CAF9', maxBarThickness: 40 }, { scales: barScales });
    // 5) Status (garis; kategori banyak -> area bisa digeser/drag ke samping)
    const status = byLabel(count(r => r.status));
    const w = $('#b-status-w'); if (w) { w.style.width = Math.max(status.length * 70, 100) + 'px'; w.style.minWidth = '100%'; }
    mk('b-status', 'line', status, { borderColor: '#5BB8F0', backgroundColor: '#5BB8F0', pointRadius: 4, borderWidth: 3, tension: 0 },
      { scales: { x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 55, minRotation: 55, callback(v) { return short(this.getLabelForValue(v), 16); } } }, y: { beginAtZero: true, grace: '12%', ticks: { precision: 0 } } } });
    // 6) 4M Analysis (pie)
    const m4 = byCount(count(r => r.analysis));
    mk('b-4m', 'pie', m4, { backgroundColor: m4.map((e, i) => pieColor(i)), borderColor: '#ffffff', borderWidth: 1 });
    $('#b-4m-lg').innerHTML = legendHTML(m4.map(e => e[0]), m4.map(e => e[1]));
    // 7) Years (kolom merah)
    mk('b-years', 'bar', count(r => r.date.slice(0, 4)).sort((a, b) => a[0].localeCompare(b[0])), { backgroundColor: '#FF8A80', maxBarThickness: 44 }, { scales: barScales });
    // 8) Close Date: jumlah SCAR per bulan penutupan (kolom due = Close Date); yang belum punya Close Date tidak ikut grafik, dihitung di ringkasan
    const closed = rows.filter(r => r.due);
    // Total SCAR per Plant (kolom plant; yang belum diisi dikelompokkan "Belum diisi")
    const plantEntries = byCount(count(r => String(r.plant || '').trim() || 'Belum diisi'));
    const cEl = $('#b-plant');
    if (plantEntries.length) mk('b-plant', 'bar', plantEntries, { backgroundColor: '#81C995', maxBarThickness: 44 }, { scales: barScales });
    else if (cEl) cEl.parentElement.innerHTML = '<div class="empty">Belum ada data Plant.</div>';
    // Ringkasan Close Date (tiap kotak bisa diklik -> daftar SCAR di baliknya)
    const sum = $('#b-closesum');
    if (sum) {
      const dayMs = 86400000, toT = v => { const t = Date.parse(String(v).slice(0, 10) + 'T00:00:00Z'); return isNaN(t) ? null : t; };
      const lead = r => { const a = toT(r.date), b = toT(r.due); return a != null && b != null && b >= a ? (b - a) / dayMs : null; };
      const nowT = toT(new Date().toISOString().slice(0, 10));
      const leads = closed.map(r => ({ r, d: lead(r) })).filter(x => x.d != null);
      const avg = leads.length ? leads.reduce((x, y) => x + y.d, 0) / leads.length : null;
      const maxD = leads.length ? Math.max.apply(null, leads.map(x => x.d)) : null;
      const ds = closed.map(r => String(r.due).slice(0, 10)).sort();
      const first = ds[0], last = ds[ds.length - 1];
      const fmtD = v => v ? new Date(v + 'T00:00:00').toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
      const yc = new Map(); closed.forEach(r => { const y = String(r.due).slice(0, 4); yc.set(y, (yc.get(y) || 0) + 1); });
      const years = [...yc.entries()].sort((a, b) => a[0].localeCompare(b[0]));
      const pct = rows.length ? Math.round(closed.length * 100 / rows.length) : 0;
      const tile = (key, cls, big, label) => `<button type="button" class="cs click ${cls}" data-cs="${key}"><b>${big}</b><span>${label}</span></button>`;
      sum.innerHTML = tile('closed', 'ok', closed.length, 'SCAR sudah ada Close Date (' + pct + '%)') +
        tile('open', '', rows.length - closed.length, 'Belum ada Close Date') +
        tile('first', '', fmtD(first), 'Close Date paling awal') +
        tile('last', '', fmtD(last), 'Close Date terbaru') +
        tile('avg', '', avg == null ? '-' : (Math.round(avg * 10) / 10).toLocaleString('id-ID') + ' hari', 'Rata-rata Issue Date → Close Date') +
        tile('max', '', maxD == null ? '-' : maxD + ' hari', 'Penyelesaian terlama') +
        `<div class="cs wide"><span>Close per tahun (klik tahun untuk detail)</span><div class="cy">${years.map(([y, n]) => `<button type="button" class="chip" data-cs="y:${y}">${y}: <b>${n}</b></button>`).join('') || '<b>-</b>'}</div></div>`;

      const withLead = r => Object.assign({}, r, { lt: lead(r) == null ? '' : lead(r) });
      const byDueDesc = (a, b) => String(b.due).localeCompare(String(a.due)) || String(b.no).localeCompare(String(a.no));
      const colsClosed = [{ k: 'no', l: 'SCAR No.' }, { k: 'date', l: 'Issue Date', t: 'date' }, { k: 'due', l: 'Close Date', t: 'date' }, { k: 'lt', l: 'Lama (hari)', t: 'num' },
        { k: 'level', l: 'Level', t: 'badge' }, { k: 'model', l: 'Model' }, { k: 'family', l: 'Family' }, { k: 'status', l: 'Status', t: 'badge' }, { k: 'pn', l: 'P/N' }, { k: 'desc', l: 'Problem Description' }];
      const colsOpen = colsClosed.filter(c => c.k !== 'due').map(c => c.k === 'lt' ? { k: 'lt', l: 'Umur sejak Issue (hari)', t: 'num' } : c);
      const detail = key => {
        if (key === 'closed') return { t: 'SCAR sudah ada Close Date', n: 'Urut Close Date terbaru.', list: closed.slice().sort(byDueDesc).map(withLead), cols: colsClosed };
        if (key === 'open') return { t: 'SCAR belum ada Close Date', n: 'Umur = hari sejak Issue Date sampai hari ini. Urut paling lama dulu.',
          list: rows.filter(r => !r.due).map(r => Object.assign({}, r, { lt: nowT != null && toT(r.date) != null ? Math.max(0, Math.round((nowT - toT(r.date)) / dayMs)) : '' })).sort((a, b) => (Number(b.lt) || 0) - (Number(a.lt) || 0)), cols: colsOpen };
        if (key === 'first' || key === 'last') { const d = key === 'first' ? first : last; return { t: 'Close Date ' + (key === 'first' ? 'paling awal' : 'terbaru') + ' — ' + fmtD(d), n: '', list: closed.filter(r => String(r.due).slice(0, 10) === d).map(withLead), cols: colsClosed }; }
        if (key === 'avg') return { t: 'Lama penyelesaian per SCAR', n: 'Rata-rata ' + (avg == null ? '-' : (Math.round(avg * 10) / 10).toLocaleString('id-ID') + ' hari') + ' dari ' + leads.length + ' SCAR (Issue Date → Close Date). Urut terlama dulu.', list: leads.slice().sort((a, b) => b.d - a.d).map(x => withLead(x.r)), cols: colsClosed };
        if (key === 'max') return { t: 'Penyelesaian terlama — ' + maxD + ' hari', n: '', list: leads.filter(x => x.d === maxD).map(x => withLead(x.r)), cols: colsClosed };
        if (key.slice(0, 2) === 'y:') { const y = key.slice(2); return { t: 'Close Date tahun ' + y, n: 'Urut Close Date terbaru.', list: closed.filter(r => String(r.due).slice(0, 4) === y).sort(byDueDesc).map(withLead), cols: colsClosed }; }
        return null;
      };
      sum.onclick = e => { const el = e.target.closest('[data-cs]'); if (!el || !sum.contains(el)) return; const d = detail(el.dataset.cs); if (d) showCloseDetail(d); };
    }
    enableAllDrag();
  }

  function drawGraphs(rows) {
    gcharts.forEach(c => c.destroy());
    gcharts = [];

    if (!window.Chart) {
      ['g-trend', 'g-pie'].forEach(id => {
        const el = $('#' + id);
        if (el) el.parentElement.innerHTML = '<div class="empty">Chart.js tidak termuat. Cek koneksi internet & baris &lt;script&gt; Chart.js di file HTML.</div>';
      });
      return;
    }

    const dk = document.documentElement.getAttribute('data-theme') === 'dark';
    Chart.defaults.color = dk ? '#c3cad5' : '#4b5563';
    Chart.defaults.borderColor = dk ? '#2e3642' : '#eceff3';
    Chart.defaults.font.family = 'Inter, system-ui, sans-serif';

    const c0 = cfg.charts[0];
    const sumKey = c0.sum;
    const val = r => sumKey ? (Number(r[sumKey]) || 0) : 1;
    const yLabel = sumKey ? 'Total Qty' : 'Jumlah Data';

    // 0) Grafik lingkaran per kategori (chart dengan pie:true di config.js, mis. Defect by Model)
    cfg.charts.forEach((c, ci) => {
      const el = $('#c-pie-' + ci); if (!el) return;
      const m = {};
      rows.forEach(r => { [].concat(r[c.k] ?? []).forEach(k => { if (k) m[k] = (m[k] || 0) + (c.sum ? (Number(r[c.sum]) || 0) : 1); }); });
      const e = Object.entries(m).sort((a, b) => b[1] - a[1]);
      gcharts.push(new Chart(el, {
        type: 'pie', plugins: [valueLabels],
        data: { labels: e.map(x => x[0]), datasets: [{ data: e.map(x => x[1]), backgroundColor: e.map((x, i) => pieColor(i)), borderColor: '#ffffff', borderWidth: 2 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
          onClick: (ev, els) => { if (cfg.top3 && els.length) showTopDetail(e[els[0].index][0], 0, rows, c.k); },
          onHover: (ev, els) => { if (cfg.top3 && ev.native) ev.native.target.style.cursor = els.length ? 'pointer' : 'default'; } }
      }));
      enableAllDrag(el.closest('.chart'));
    });

    // 1) Tren per bulan
    const byMonth = {};
    rows.forEach(r => { const ym = r.date.slice(0, 7); byMonth[ym] = (byMonth[ym] || 0) + val(r); });
    const keys = Object.keys(byMonth).sort().filter(k => k >= '2026-01');   // tren mulai dari Januari 2026
    const labels = [], data = [];
    if (keys.length) {
      let [y, m] = keys[0].split('-').map(Number);
      const [ey, em] = keys[keys.length - 1].split('-').map(Number);
      while (y < ey || (y === ey && m <= em)) {
        const k = y + '-' + String(m).padStart(2, '0');
        labels.push(MONTHS[m - 1].slice(0, 3) + ' ' + y);
        data.push(byMonth[k] || 0);
        m++; if (m > 12) { m = 1; y++; }
      }
    }
    gcharts.push(new Chart($('#g-trend'), {
      type: 'bar',                                        // ganti 'line' untuk grafik garis
      data: { labels, datasets: [{ label: yLabel, data, backgroundColor: '#7CC4F4', borderColor: '#7CC4F4', borderRadius: 6, maxBarThickness: 48, tension: 0.3 }] },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }
      }
    }));

    // 2) Komposisi. FTQ: lingkaran (pie) jumlah defect Position IB vs ROB (cfg.pie); modul lain: doughnut per grafik pertama
    const pc = cfg.pie || c0;
    const pval = r => pc.sum ? (Number(r[pc.sum]) || 0) : 1;
    const norm = v => String(v ?? '').trim();
    const comp = {};
    if (pc.only) pc.only.forEach(k => { comp[k] = 0; });                 // IB & ROB selalu tampil walau salah satunya 0
    rows.forEach(r => [].concat(r[pc.k] ?? []).forEach(kk => {
      let k = norm(kk); if (!k) return;
      if (pc.only) { const hit = pc.only.find(o => o.toUpperCase() === k.toUpperCase()); if (!hit) return; k = hit; }
      comp[k] = (comp[k] || 0) + pval(r);
    }));
    const entries = Object.entries(comp).sort((a, b) => b[1] - a[1]);
    const noData = !entries.some(e => e[1] > 0);
    const POS_COLOR = { IB: '#5BB8F0', ROB: '#7BD389' };                 // warna tetap: IB biru muda, ROB hijau muda
    const sliceColor = (k, i) => (pc.only && POS_COLOR[k]) || pieColor(i);
    gcharts.push(new Chart($('#g-pie'), {
      type: cfg.pie ? 'pie' : 'doughnut',
      plugins: [valueLabels],
      data: {
        labels: entries.map(e => e[0]),
        datasets: [{ data: noData ? [] : entries.map(e => e[1]), backgroundColor: entries.map((e, i) => sliceColor(e[0], i)), borderColor: '#ffffff', borderWidth: 2 }]
      },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: cfg.pie ? 0 : '60%',
        plugins: { legend: { display: false } }
      }
    }));
    const lg = $('#g-pie-lg');
    if (lg) {
      lg.innerHTML = entries.map((e, i) => `<div title="${esc(e[0])}"${cfg.top3 && cfg.pie ? ` data-ck="${esc(cfg.pie.k)}" data-cv="${esc(e[0])}"` : ''}><i style="background:${sliceColor(e[0], i)}"></i><span>${esc(e[0])}</span><b>${e[1]}</b></div>`).join('');
      enableAllDrag(lg.parentElement);
    }
  }

  // Ambil data dari database. Bila tampilan sedang dikosongkan, baris lama tetap disembunyikan (hanya data baru yang tampil).
  // force=false (auto-refresh): menggambar ulang hanya bila datanya berubah.
  async function reload(force, skipView) {
    const [, rows, rw, docs, lg] = await Promise.all([skipView ? null : loadView().catch(() => {}), loadData(mod), mod === 'ftq' ? loadRework() : Promise.resolve(null), mod === 'ftq' ? loadRwDocs() : Promise.resolve(null), mod === 'rt' && dbReady() ? loadRtLog() : Promise.resolve(null)]);
    if (lg) { rtLog = lg.rows; rtLogErr = lg.error; }
    lastLoad = Date.now();
    if (docs) rwDocs = docs;
    if (rw) { rwAll = rw.rows; rwErr = rw.error; attachRework(rows, rwAll); attachRwDocs(rows, rwDocs); }
    canonNames(rows);
    fullRows = rows;
    pruneStaleFilters(rows);
    if (onlyKeys && onlyInfo && onlyKeyFn) onlyInfo.shown = rows.filter(r => onlyKeys.has(onlyKeyFn(r))).length;
    const shown = cleared ? rows.filter(r => !hidden.has(String(r._id))) : rows;
    // tanda-tangan data: SEMUA isi baris ikut dihitung (bukan hanya jumlah & id), supaya edit Qty Rework / Remarks dari halaman lain langsung terlihat
    const hsh = str => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return h; };
    const nsig = 'v' + hidden.size + ':' + (isFileOff() ? 'off' : 'on') + ':' + viewStamp + ':' + (onlyInfo ? onlyInfo.name : '') + ':' + (st.maxDay || '') + ':' + (onlyKeys ? onlyKeys.size : 0) + '|' + shown.length + '|' + hsh(JSON.stringify(shown)) + '|lg' + rtLog.length + ':' + (rtLog[0] ? rtLog[0].id : 0) + '|rw' + rwAll.map(x => x.id + ':' + x.qty).join(',') + '|rd' + rwDocs.map(x => x.no).join(',');
    if (!force && nsig === sig) return;
    sig = nsig;
    all = shown;
    render();
  }
  const refresh = () => reload(true);

  // Data selalu mengikuti database: muat ulang saat halaman kembali dilihat (mis. setelah hapus/input di halaman lain)
  // FTQ memiliki histori dan relasi rework yang lebih besar. Hindari fetch + hitung ulang
  // terlalu sering; refresh manual tetap tersedia. Modul lain mempertahankan interval lama.
  const refreshAge = mod === 'ftq' ? 60000 : 8000;
  const refreshInterval = mod === 'ftq' ? 120000 : 30000;
  const stale = () => !document.hidden && Date.now() - lastLoad > refreshAge && !$('.cd-overlay') && !$('.dx-ov') && !$('#imp-modal');
  window.addEventListener('pageshow', e => { if (e.persisted) reload(false); });
  document.addEventListener('visibilitychange', () => { if (stale()) reload(false); });
  window.addEventListener('focus', () => { if (stale()) reload(false); });
  setInterval(() => { if (stale()) reload(false); }, refreshInterval);

  // Tampilan awal sambil memuat data
  app.innerHTML = topbar(cfg.name + ' Dashboard', nav) + '<div class="page"><div class="empty" style="padding:40px">Memuat data...</div></div>';
  bindCommon();
  refresh().then(() => {                                   // dari menu ⋮ → Export / Import modul ini
    const act = /^#(export|import)$/.exec(location.hash);
    if (!act) return;
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(() => { const b = $('#f-' + act[1]); if (b) b.click(); }, 700);   // beri waktu modul impor/ekspor memasang tombolnya
  });
})();