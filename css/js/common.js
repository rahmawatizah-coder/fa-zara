/* common.js — sesi login, data (Supabase), komponen UI, export Excel, halaman Login & Menu
   Wajib dimuat SETELAH config.js */

/* ---------- HELPER ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};
const sortRows = rows => rows.map((r, i) => [r, i])
  .sort((a, b) => (b[0].date || '').localeCompare(a[0].date || '') || b[1] - a[1])
  .map(x => x[0]);

/* ---------- REFRESH BROWSER = KEMBALI KE LOGIN ----------
   Bila halaman dimuat ulang (F5 / Ctrl+R / tombol reload), sesi login dihapus
   sehingga pengguna kembali ke menu login. Pindah halaman lewat tombol/tautan tidak terpengaruh. */
(function () {
  try {
    const nav = performance.getEntriesByType('navigation')[0];
    if (nav && nav.type === 'reload' && sessionStorage.getItem('ftq_user')) {
      sessionStorage.removeItem('ftq_user');
      Object.keys(sessionStorage).filter(k => k.indexOf('qc_filters_') === 0).forEach(k => sessionStorage.removeItem(k));
      Object.keys(localStorage).filter(k => k.indexOf('sb-') === 0).forEach(k => localStorage.removeItem(k));
    }
  } catch (e) { /* abaikan */ }
})();

/* ---------- SUPABASE ---------- */
const sb = (window.supabase && !SUPABASE_URL.includes('ISI_'))
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
  : null;

/* ---------- SESI LOGIN (info tampilan; autentikasi asli di Supabase) ---------- */
const getUser   = () => { try { return JSON.parse(sessionStorage.getItem('ftq_user')); } catch (e) { return null; } };
const setUser   = u  => sessionStorage.setItem('ftq_user', JSON.stringify(u));
const clearUser = () => { sessionStorage.removeItem('ftq_user'); Object.keys(sessionStorage).filter(k => k.indexOf('qc_filters_') === 0).forEach(k => sessionStorage.removeItem(k)); };   // logout juga menghapus filter yang diingat

function requireLogin() {
  const u = getUser();
  if (!u) { location.replace(PAGE_LOGIN); return null; }
  return u;
}
async function logout() {
  clearUser();
  try { if (sb) await sb.auth.signOut(); } catch (e) {}
  location.href = PAGE_LOGIN;
}

/* Ambil modul dari <body data-module="..."> (boleh isi key: ftq/scar/rt atau slug: redtag) */
function resolveModule() {
  const key = document.body.dataset.module;
  const mod = MODULES[key] ? key : Object.keys(MODULES).find(k => MODULES[k].slug === key);
  if (!mod) {
    $('#app').innerHTML = '<div style="padding:40px"><h2>Modul tidak ditemukan</h2>' +
      '<p style="color:var(--muted);margin-top:8px">Atribut data-module di &lt;body&gt; berisi "' + esc(key) +
      '". Isi yang benar: ftq, scar, atau rt.</p></div>';
    return null;
  }
  return mod;
}

/* ---------- TOAST ---------- */
function toast(msg, bad) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.className = 'toast', 3200);
}

/* ---------- DATA (Supabase) ---------- */
// Kolom "desc" di aplikasi = kolom "description" di database
const toDb = r => { const o = { ...r }; Object.keys(o).forEach(k => { if (k[0] === '_') delete o[k]; });
  ['due', 'proddate'].forEach(k => { if (k in o && (o[k] === '' || o[k] == null)) o[k] = null; });   // kolom tanggal opsional: kosong = NULL
  if ('desc' in o) { o.description = o.desc; delete o.desc; } return o; };
const fromDb = r => {
  const o = { ...r };
  if ('description' in o) { o.desc = o.description; delete o.description; }
  o._id = r.id;                       // id baris, hanya untuk fitur Hapus (tidak ditampilkan / tidak diexport)
  o._ru = r.remarks_updated_at || null;   // waktu REMARKS terakhir diubah (khusus Red Tag; dipakai untuk urutan "Red Tag Terbaru")
  delete o.remarks_updated_at;
  o._ca = r.created_at || null;           // waktu data pertama masuk (pembeda 'baru masuk' vs 'diedit' di Red Tag Terbaru)
  delete o.id; delete o.created_at;
  return o;
};
function dbReady() {
  if (!sb) {
    toast('Supabase belum siap: isi SUPABASE_URL & SUPABASE_KEY di config.js dan pastikan baris <script> Supabase ada.', true);
    return false;
  }
  return true;
}

// Ambil semua data modul (urut lama -> baru), otomatis halaman per 1000 baris
async function loadData(mod) {
  if (!dbReady()) return [];
  const table = MODULES[mod].slug, size = 1000, out = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await sb.from(table).select('*')
      .order('date', { ascending: true }).order('id', { ascending: true })
      .range(from, from + size - 1);
    if (error) { console.error(error); toast('Gagal memuat data: ' + error.message, true); return out.map(fromDb); }
    out.push(...data);
    if (data.length < size) break;
  }
    const rows = out.map(fromDb);
  if (mod === 'ftq') rows.forEach(r => { if (!String(r.serial ?? '').trim()) r.serial = 'N/A'; });
  return rows;
}
// Ambil n data terbaru (untuk "Recent Entries")
async function loadRecent(mod, n) {
  if (!dbReady()) return [];
  // Urut berdasarkan waktu data MASUK (input maupun impor), bukan tanggal kejadian
  let { data, error } = await sb.from(MODULES[mod].slug).select('*')
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(n);
  if (error && /created_at/i.test(error.message || '')) {      // tabel tanpa kolom created_at: urut berdasarkan id
    ({ data, error } = await sb.from(MODULES[mod].slug).select('*').order('id', { ascending: false }).limit(n));
  }
  if (error) { console.error(error); toast('Gagal memuat data: ' + error.message, true); return []; }
  return data.map(fromDb);
}
// Simpan 1 baris. Mengembalikan error (atau null bila sukses)
async function insertRow(mod, rec) {
  if (!dbReady()) return { message: 'Supabase belum siap' };
  const { error } = await sb.from(MODULES[mod].slug).insert(toDb(rec));
  return error || null;
}
// Nomor berikutnya (SCAR-008, RT-009, ...)
async function nextNo(mod) {
  const cfg = MODULES[mod];
  if (!cfg.prefix || !dbReady()) return '';
  const { data } = await sb.from(cfg.slug).select(cfg.idKey).order('id', { ascending: false }).limit(50);
  const max = (data || []).reduce((m, r) => Math.max(m, parseInt(String(r[cfg.idKey]).replace(/\D/g, '')) || 0), 0);
  return cfg.prefix + String(max + 1).padStart(3, '0');
}

/* ---------- REWORK FTQ (tabel ftq_rework, lihat supabase/15-ftq-rework.sql) ---------- */
async function loadRework() {
  if (!dbReady()) return { rows: [], error: null };
  const out = [], size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await sb.from('ftq_rework').select('*')
      .order('date', { ascending: true }).order('id', { ascending: true }).range(from, from + size - 1);
    if (error) { console.warn('ftq_rework:', error.message); return { rows: [], error }; }
    out.push(...data);
    if (data.length < size) break;
  }
  return { rows: out, error: null };
}
async function addRework(rec) {
  if (!dbReady()) return { message: 'Supabase belum siap' };
  const { error } = await sb.from('ftq_rework').insert(rec);
  return error || null;
}
async function deleteRework(id) {
  if (!dbReady()) return { message: 'Supabase belum siap' };
  const { data, error } = await sb.from('ftq_rework').delete().eq('id', id).select('id');
  if (error) return error;
  return (data && data.length) ? null : { message: 'Tidak ada baris yang terhapus (hanya Engineering yang boleh menghapus).' };
}
// Hanya defect "Missing" (missing component) yang disambungkan ke rework; problem lain sumber reworknya dari file Rework yang diupload
// Missing Clip TIDAK di-rework; missing connector / wire / TPA / lever / cavity / dll disambungkan.
const isMissingDefect = r => /missing/i.test(String(r && r.problem || '')) && !/^\s*\w+\s+clip\b/i.test(String(r && r.desc || ''));
// Pasang total rework ke tiap baris FTQ: _rwq = total qty rework, _rwn = jumlah catatan rework
function attachRework(rows, rw) {
  const m = new Map();
  rw.forEach(x => { const a = m.get(String(x.ftq_id)) || { q: 0, n: 0 }; a.q += Number(x.qty) || 0; a.n++; m.set(String(x.ftq_id), a); });
  rows.forEach(r => { const a = m.get(String(r._id)); r._rwq = a ? a.q : 0; r._rwn = a ? a.n : 0; });
  return rows;
}

/* ---------- SAMBUNGAN FTQ <-> DOKUMEN REWORK (file upload) ----------
   Dicocokkan lewat Project (= Model), Family, dan Content tanpa serial (kata yang memuat angka dibuang, mis. "MISSING CONN 15487798" -> "missing conn";
   tiap kata Content harus cocok awalan dengan kata di Problem/Deskripsi FTQ, jadi "conn" cocok "Connector"). Tanggal rework tidak boleh sebelum tanggal defect. */
async function loadRwDocs() {
  if (!sb) return [];
  const out = [], size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await sb.from('rework').select('*').order('date', { ascending: true }).range(from, from + size - 1);
    if (error) return out.map(fromDb);              // tabel rework belum ada: sambungan dilewati tanpa pesan
    out.push(...data);
    if (data.length < size) break;
  }
  return out.map(fromDb);
}
const rwWordsOf = t => String(t || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w && !/\d/.test(w));
const rwNorm = t => String(t || '').toLowerCase().replace(/\s+/g, '');
function rwMatch(r, d) {
  const fam = rwNorm(d.family), rf = rwNorm(r.family);
  if (fam && rf && fam !== rf) return false;
  const projs = String(d.project || '').split(/[,;/&]+|\s+dan\s+/i).map(rwNorm).filter(Boolean), m = rwNorm(r.model);
  if (projs.length && !projs.some(p => m === p || m.startsWith(p))) return false;
  const dw = rwWordsOf(d.content);
  if (!dw.length) return false;
  const fw = rwWordsOf((r.problem || '') + ' ' + (r.desc || ''));
  if (!dw.every(w => fw.some(x => x.startsWith(w) || (x.length >= 3 && w.startsWith(x))))) return false;
  if (d.date && r.date && String(d.date) < String(r.date)) return false;
  return true;
}
function attachRwDocs(rows, docs) {
  rows.forEach(r => { r._rwdocs = (docs && isMissingDefect(r)) ? docs.filter(d => rwMatch(r, d)) : []; });
  return rows;
}

/* ---------- KOMPONEN UI ---------- */
/* Logo: file di folder utama (LOGO_FILE di config.js). Bila file tidak ada, dipakai gambar bawaan di bawah. */
const LOGO_QC = 'data:image/png;base64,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';   // logo QC tertanam langsung (tidak bergantung pada file di folder assets)
const LOGO_LIST = [...new Set([LOGO_QC, 'assets/logo-qc.png', 'assets/logo.png', 'assets/Logo.png', 'assets/logo.PNG', 'assets/logo.jpg', 'assets/logo.svg', 'logo.png', 'logo.svg'].filter(Boolean))];
const LOGO_FALLBACK = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><path d="M48 4 84 18v26c0 22-15 38-36 48C27 82 12 66 12 44V18Z" fill="#ffffff" stroke="#CD7925" stroke-width="5" stroke-linejoin="round"/><path d="M30 50 43 63 68 34" fill="none" stroke="#5BB8F0" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>');
// Bila file logo tidak ditemukan, otomatis coba nama berikutnya di LOGO_LIST (terakhir: logo bawaan)
function logoNext(img) {
  const i = (+img.dataset.i || 0) + 1;
  img.dataset.i = i;
  img.src = i < LOGO_LIST.length ? LOGO_LIST[i] : LOGO_FALLBACK;
  if (i >= LOGO_LIST.length) img.onerror = null;
}
const LOGO_SRC = LOGO_LIST[0];
const shieldSVG = `<img src="${LOGO_SRC}" data-i="0" alt="Logo" onerror="logoNext(this)">`;
(function () {
  try {
    const st = document.createElement('style');
    st.textContent = '.shield{border:0!important;border-radius:0!important;width:auto!important;height:96px!important}.brand .logo{border:0!important;width:auto!important;height:46px!important;padding:3px 8px!important;box-sizing:border-box;background:#fff!important;border-radius:10px!important}' +
    '.shield img,.brand .logo img{width:auto;height:100%;max-width:100%;object-fit:contain;display:block}';
    document.head.appendChild(st);
    let l = document.querySelector('link[rel~="icon"]');
    if (!l) { l = document.createElement('link'); l.rel = 'icon'; document.head.appendChild(l); }
    l.href = LOGO_QC;
  } catch (e) { /* abaikan */ }
})();

function topbar(crumb, navBtn) {
  const u = getUser();
  const words = String(u.name || '').trim().split(/\s+/).filter(Boolean);
  const ini = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '??').replace(/[^A-Za-z0-9]/g, '').slice(0, 2)).toUpperCase() || '??';
  return `<div class="topbar">
    <div class="brand" data-href="${PAGE_MENU}" title="Kembali ke menu"><div class="logo">${shieldSVG}</div>
      <div><div class="t1" style="font-size:17px">Quality Control FA${crumb ? `<span class="slash">/</span><span class="crumb">${esc(crumb)}</span>` : ''}</div>
      <div class="t2" style="letter-spacing:.4px;font-size:11.5px">Universe of Quality</div></div></div>
    <div class="right">
      ${crumb ? `<button class="btn" data-href="${PAGE_MENU}">← Menu</button>` : ''}
      ${navBtn ? `<button class="btn" data-href="${navBtn.href}">${navBtn.label}</button>` : ''}
      ${window.QCTheme ? QCTheme.btnHTML() : ''}
      <div class="user"><div class="avatar" data-qk style="cursor:pointer" title="${esc(u.name)} · ${esc(ROLE_LABEL[u.role] || u.role)}">${esc(ini)}</div></div>
      <button type="button" class="btn qk-btn" data-qk title="Menu lainnya" aria-label="Menu lainnya">⋮</button>
    </div></div>`;
}
function bindCommon() {
  document.querySelectorAll('[data-href]').forEach(el => el.addEventListener('click', () => { location.href = el.dataset.href; }));
  const lo = $('#btn-logout');
  if (lo) lo.addEventListener('click', logout);
}

function badge(v) {
  const c = 'b-' + String(v).toLowerCase().replace(/\s+/g, '');
  return `<span class="badge ${c}">${esc(v)}</span>`;
}
function renderTable(cfg, rows, opts) {
  opts = opts || {};
  const sel = opts.select && rows.some(r => r._id != null);
  const del = opts.del && rows.some(r => r._id != null);
  const edt = opts.edit && rows.some(r => r._id != null);
  const cols = cfg.cols.filter(c => c.t !== 'rw' || rows.some(r => r._rwq !== undefined));   // kolom Rework hanya bila datanya dimuat
  const th = (sel ? '<th style="width:36px"><input type="checkbox" data-sel-all title="Pilih semua baris yang tampil"></th>' : '') +
    cols.map(c => `<th class="c-${esc(c.k)}">${c.l}</th>`).join('') + (del || edt ? '<th>Aksi</th>' : '');
  const body = rows.map(r => (r._new ? '<tr class="row-new" title="Data baru dari upload terbaru">' : r._upd ? '<tr class="row-upd' + (r._updBy === 'admin' ? ' row-upd-adm' : '') + '" title="Data diperbarui' + (r._updBy ? ' oleh ' + esc(ROLE_LABEL[r._updBy] || r._updBy) : '') + (r._updAt ? ' ' + esc(r._updAt) : '') + '">' : '<tr>') + (sel ? `<td><input type="checkbox" data-sel="${esc(r._id)}"></td>` : '') + cols.map(c => {
    const v = r[c.k];
    if (c.t === 'rw') {
      if (!isMissingDefect(r)) return '<td class="mono" title="Rework hanya disambungkan untuk Missing Component; sumber lain dari file Rework yang diupload">–</td>';
      const q = Number(r.qty) || 0, d = r._rwq || 0, nd = (r._rwdocs || []).length, ok = d > 0 || nd > 0, cls = ok ? 'rw-done' : 'rw-none';   // ada data rework (catatan atau dokumen file upload) = sudah dirework
      return `<td><button type="button" class="rw-btn ${cls}" data-rw="${esc(r._id)}" title="Klik untuk melihat detail rework">${d > 0 ? 'Sudah dirework (' + d + '/' + q + ')' : nd > 0 ? 'Sudah dirework (' + nd + ' dok)' : 'Belum dirework'} ›</button></td>`;
    }
    if (c.t === 'dup') return `<td class="c-${esc(c.k)}">${v ? `<span class="dup-badge" title="Data ganda: Part Number yang sama muncul di ${esc(String(v).slice(1))} baris">${esc(v)}</span>` : ''}</td>`;
    if (c.t === 'badge') return `<td class="c-${esc(c.k)}">${badge(v)}</td>`;
    if (c.t === 'date' || c.t === 'num') return `<td class="mono c-${esc(c.k)}">${esc(v)}</td>`;
    return `<td class="c-${esc(c.k)}">${esc(v)}</td>`;
  }).join('') + (del || edt ? `<td style="white-space:nowrap">${edt ? `<button type="button" class="btn" style="padding:4px 10px;margin-right:6px" data-edit="${esc(r._id)}">Edit</button>` : ''}${del ? `<button type="button" class="btn danger" style="padding:4px 10px" data-del="${esc(r._id)}">Hapus</button>` : ''}</td>` : '') + '</tr>').join('');
  const ncol = cols.length + (sel ? 1 : 0) + (del || edt ? 1 : 0);
  const empty = `<tr><td colspan="${ncol}" class="empty" style="text-align:center;padding:24px">Tidak ada data</td></tr>`;
  return `<div class="tbl-scroll"><table><thead><tr>${th}</tr></thead><tbody>${body || empty}</tbody></table></div>`;
}

/* ---------- HAPUS DATA (hanya Admin & Engineering) ----------
   Ini satu-satunya tempat di aplikasi yang menghapus baris di database Supabase.
   Izin sebenarnya dijaga database (RLS: policy "admin dan input boleh hapus"),
   pengecekan role di sini hanya lapis tambahan. */
const canDelete = () => { const u = getUser(); return !!u && (u.role === 'admin' || u.role === 'input'); };   // tombol Hapus/Edit tampil
// Hapus PERMANEN hanya Engineering (role 'input'). Admin melihat tombolnya, tetapi hanya mendapat peringatan.
const canPermDelete = () => { const u = getUser(); return !!u && u.role === 'input'; };
function adminDeleteNotice() {
  if (!document.getElementById('adn-style')) {
    const st = document.createElement('style'); st.id = 'adn-style';
    st.textContent = `.adn-ov{position:fixed;inset:0;background:rgba(31,41,55,.45);z-index:90;display:flex;align-items:center;justify-content:center;padding:20px}
      .adn-box{width:min(460px,100%);background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:26px 28px;box-shadow:0 12px 32px rgba(17,24,39,.18)}
      .adn-box h3{font-size:18px;margin-bottom:12px}.adn-box p{font-size:14px;line-height:1.55;margin-bottom:10px}
      .adn-warn{background:#FFF6D6;border:1px solid #F0D27A;color:#7A5A00;border-radius:8px;padding:11px 14px;font-size:13px;line-height:1.5;margin-bottom:16px}
      .adn-act{display:flex;justify-content:flex-end}`;
    document.head.appendChild(st);
  }
  const ov = document.createElement('div');
  ov.className = 'adn-ov';
  ov.innerHTML = `<div class="adn-box" role="alertdialog" aria-modal="true"><h3>Hapus permanen tidak bisa dilakukan Admin</h3>
    <p>Data tidak dihapus.</p>
    <div class="adn-warn"><b>Perhatian:</b> penghapusan permanen dari database <b>harus dikonfirmasi oleh Engineering</b>. Hubungi Engineering, dan hapus dilakukan dari akun Engineering.</div>
    <div class="adn-act"><button type="button" class="btn accent">Mengerti</button></div></div>`;
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
  ov.querySelector('button').addEventListener('click', close);
  document.body.appendChild(ov);
  ov.querySelector('button').focus();
}

// Hapus baris berdasarkan id. Mengembalikan { deleted, error }.
async function deleteRows(mod, ids) {
  if (!canPermDelete()) return { deleted: 0, error: { message: 'Hapus permanen hanya bisa dilakukan Engineering. Hubungi Engineering untuk konfirmasi.' } };
  if (!dbReady()) return { deleted: 0, error: { message: 'Supabase belum siap' } };
  const list = [...new Set(ids.filter(i => i != null))];
  let deleted = 0;
  for (let i = 0; i < list.length; i += 100) {
    const { data, error } = await sb.from(MODULES[mod].slug).delete().in('id', list.slice(i, i + 100)).select('id');
    if (error) return { deleted, error };
    deleted += (data || []).length;
  }
  // RLS yang menolak tidak memberi error, hanya 0 baris terhapus -> kabari pengguna
  if (deleted < list.length) {
    return { deleted, error: { message: deleted ? 'Sebagian baris tidak terhapus (' + deleted + ' dari ' + list.length + ').' : 'Tidak ada baris yang terhapus. Anda tidak punya izin, atau sesi login habis — login ulang.' } };
  }
  return { deleted, error: null };
}

// Dialog konfirmasi hapus. Mengembalikan Promise<boolean>.
function confirmDelete(mod, rows) {
  const canEdit = canDelete;   // Admin & Engineering

async function updateRow(mod, id, rec) {
  if (!canEdit()) return { message: 'Role Anda tidak punya izin mengubah data.' };
  if (!dbReady()) return { message: 'Supabase belum siap' };
  const { data, error } = await sb.from(MODULES[mod].slug).update(toDb(rec)).eq('id', id).select('id');
  if (error) {
    if (error.code === '23505') return { message: 'Nomor sudah dipakai data lain. Ganti nomornya.' };
    return error;
  }
  if (!data || !data.length) return { message: 'Perubahan ditolak. Anda tidak punya izin, sesi login habis, atau 9-edit-data.sql belum dijalankan di Supabase.' };
  return null;
}

function editRow(mod, row) {
  const cfg = MODULES[mod];
  if (!document.getElementById('ed-style')) {
    const st = document.createElement('style'); st.id = 'ed-style';
    st.textContent = `.ed-ov{position:fixed;inset:0;background:rgba(17,24,39,.45);z-index:80;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:30px 16px}
      .ed-box{width:min(920px,100%);background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:24px 28px}
      .ed-box h3{font-size:18px;margin-bottom:4px}.ed-box .ed-sub{color:var(--muted);font-size:13px;margin-bottom:16px}
      .ed-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
      .ed-grid label{display:block;font-size:11px;letter-spacing:.8px;color:var(--muted);text-transform:uppercase;margin-bottom:5px}
      .ed-grid label i{color:#dc2626}
      .ed-warn{background:#fff7e0;border:1px solid #f3cf7a;color:#7a5a00;border-radius:8px;padding:10px 14px;font-size:13px;margin:16px 0}
      .ed-act{display:flex;gap:10px;justify-content:flex-end}
      @media(max-width:760px){.ed-grid{grid-template-columns:1fr}}`;
    document.head.appendChild(st);
  }
  const fld = f => {
    const cur = row[f.k] ?? '';
    let inp;
    if (f.type === 'select') {
      const opts = f.opts.includes(cur) || cur === '' ? f.opts : [cur].concat(f.opts);
      if (f.other) {   // nilai di luar daftar (mis. hasil impor / tulis manual) tampil sebagai Others + teksnya
        const isOth = (cur !== '' && !f.opts.includes(cur)) || cur === f.other;
        const shown = isOth ? f.other : cur;
        inp = `<select class="inp" name="${f.k}"><option value="">Pilih...</option>${f.opts.map(o => `<option ${o === shown ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` +
          `<input class="inp" name="${f.k}__other" type="text" placeholder="Tulis nama ${esc(f.label)}..." value="${esc(isOth && cur !== f.other ? cur : '')}" style="margin-top:8px;${isOth ? '' : 'display:none'}">`;
      } else
      inp = `<select class="inp" name="${f.k}"><option value="">Pilih...</option>${opts.map(o => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    } else {
      inp = `<input class="inp" name="${f.k}" type="${f.type}" ${f.type === 'number' ? 'min="0" step="1"' : ''} value="${esc(cur)}">`;
    }
    return `<div><label>${f.label}${f.req ? ' <i>*</i>' : ''}</label>${inp}</div>`;
  };
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.className = 'ed-ov';
    ov.innerHTML = `<form class="ed-box" role="dialog" aria-modal="true" novalidate>
      <h3>Edit Data ${esc(cfg.name)}</h3><div class="ed-sub">Ubah isian lalu simpan. Perubahan langsung tersimpan di database Supabase.</div>
      <div class="ed-grid">${cfg.fields.map(fld).join('')}</div>
      <div class="ed-warn"><b>Perhatian:</b> data lama akan <b>diganti</b> dengan isian baru di database.</div>
      <div class="ed-act"><button type="button" class="btn" data-ed="no">Batal</button><button type="submit" class="btn accent" data-ed="yes">Simpan Perubahan</button></div></form>`;
    const done = v => { ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', e => { if (e.target === ov) done(false); });
    ov.querySelector('[data-ed="no"]').addEventListener('click', () => done(false));
    const form = ov.querySelector('form');
    cfg.fields.filter(f => f.other).forEach(f => form.elements[f.k].addEventListener('change', () => {
      const o = form.elements[f.k + '__other'], on = form.elements[f.k].value === f.other;
      o.style.display = on ? '' : 'none'; if (!on) o.value = '';
    }));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const rec = {}; let bad = null;
      cfg.fields.forEach(f => {
        const el = form.elements[f.k]; el.style.borderColor = '';
        let v = el.value.trim();
        if (f.other && v === f.other) {
          const o = form.elements[f.k + '__other']; o.style.borderColor = ''; v = o.value.trim();
          if (!v) { o.style.borderColor = 'var(--red)'; bad = bad || o; }
        }
        if (f.req && !v) { el.style.borderColor = 'var(--red)'; bad = bad || el; }
        rec[f.k] = f.type === 'number' ? (Number(v) || 0) : v;
      });
      if (bad) { toast('Lengkapi semua field yang wajib diisi (*)', true); bad.focus(); return; }
      const btn = form.querySelector('[data-ed="yes"]'); btn.disabled = true; btn.textContent = 'Menyimpan…';
      const err = await updateRow(mod, row._id, rec);
      if (err) { toast(err.message, true); btn.disabled = false; btn.textContent = 'Simpan Perubahan'; return; }
      toast('Perubahan ' + cfg.name + ' tersimpan ✔');
      done(true);
    });
    document.body.appendChild(ov);
    form.querySelector('input,select').focus();
  });
}
  const cfg = MODULES[mod];
  if (!document.getElementById('dx-style')) {
    const st = document.createElement('style'); st.id = 'dx-style';
    st.textContent = `.dx-ov{position:fixed;inset:0;background:rgba(17,24,39,.45);z-index:70;display:flex;align-items:center;justify-content:center;padding:16px}
      .dx-box{width:min(520px,100%);background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:26px 28px;max-height:90vh;overflow:auto}
      .dx-box h3{font-size:18px;margin-bottom:14px}
      .dx-box dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin-bottom:14px;font-size:14px}
      .dx-box dt{color:var(--muted)}.dx-box dd{font-weight:700}
      .dx-list{background:#fafafa;border:1px solid var(--line);border-radius:8px;padding:10px 14px;font-size:12.5px;color:var(--muted);margin-bottom:14px;line-height:1.7;max-height:140px;overflow:auto}
      .dx-warn{background:#fef2f2;border:1px solid #fca5a5;color:#b91c1c;border-radius:8px;padding:11px 14px;font-size:13px;line-height:1.5;margin-bottom:18px}
      .dx-act{display:flex;gap:10px;justify-content:flex-end}`;
    document.head.appendChild(st);
  }
  const brief = r => cfg.cols.slice(0, 4).map(c => esc(r[c.k] ?? '')).join(' · ');
  const items = rows.slice(0, 8).map(r => '<div>' + brief(r) + '</div>').join('') + (rows.length > 8 ? `<div>… dan ${rows.length - 8} baris lainnya</div>` : '');
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.className = 'dx-ov';
    ov.innerHTML = `<div class="dx-box" role="dialog" aria-modal="true"><h3>Hapus Data ${esc(cfg.name)}</h3>
      <dl><dt>Dashboard / tabel</dt><dd>${esc(cfg.name)} (${esc(cfg.slug)})</dd><dt>Jumlah data dihapus</dt><dd>${rows.length.toLocaleString('id-ID')} baris</dd></dl>
      <div class="dx-list">${items}</div>
      <div class="dx-warn"><b>Perhatian:</b> data dihapus <b>permanen dari database Supabase</b> dan tidak bisa dikembalikan.
        Kalau hanya ingin mengosongkan tampilan, gunakan tombol Clear Data.</div>
      <div class="dx-act"><button type="button" class="btn" data-dx="no">Batal</button><button type="button" class="btn danger" data-dx="yes">Ya, hapus permanen</button></div></div>`;
    const done = v => { ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', e => { if (e.target === ov) done(false); });
    ov.querySelector('[data-dx="no"]').addEventListener('click', () => done(false));
    ov.querySelector('[data-dx="yes"]').addEventListener('click', () => done(true));
    document.body.appendChild(ov);
    ov.querySelector('[data-dx="no"]').focus();
  });
}

/* ---------- EDIT DATA (hanya Admin & Engineering) ----------
   Izin sebenarnya dijaga database (RLS: policy "admin dan input boleh ubah", lihat supabase/9-edit-data.sql). */
const canEdit = canDelete;

async function updateRow(mod, id, rec) {
  if (!canEdit()) return { message: 'Role Anda tidak punya izin mengubah data.' };
  if (!dbReady()) return { message: 'Supabase belum siap' };
  const { data, error } = await sb.from(MODULES[mod].slug).update(toDb(rec)).eq('id', id).select('id');
  if (error) {
    if (error.code === '23505') return { message: 'Nomor sudah dipakai data lain. Ganti nomornya.' };
    return error;
  }
  if (!data || !data.length) return { message: 'Perubahan ditolak. Anda tidak punya izin, sesi login habis (login ulang), atau 9-edit-data.sql belum dijalankan di Supabase.' };
  return null;
}

// Dialog edit. Mengembalikan Promise<boolean> (true = tersimpan di database).
function editRow(mod, row) {
  const cfg = MODULES[mod];
  if (!document.getElementById('ed-style')) {
    const st = document.createElement('style'); st.id = 'ed-style';
    st.textContent = `.ed-ov{position:fixed;inset:0;background:rgba(17,24,39,.45);z-index:80;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:30px 16px}
      .ed-box{width:min(920px,100%);background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:24px 28px}
      .ed-box h3{font-size:18px;margin-bottom:4px}.ed-box .ed-sub{color:var(--muted);font-size:13px;margin-bottom:16px}
      .ed-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
      .ed-grid label{display:block;font-size:11px;letter-spacing:.8px;color:var(--muted);text-transform:uppercase;margin-bottom:5px}
      .ed-grid label i{color:#dc2626}
      .ed-warn{background:#fff7e0;border:1px solid #f3cf7a;color:#7a5a00;border-radius:8px;padding:10px 14px;font-size:13px;margin:16px 0}
      .ed-act{display:flex;gap:10px;justify-content:flex-end}
      @media(max-width:760px){.ed-grid{grid-template-columns:1fr}}`;
    document.head.appendChild(st);
  }
  const fld = f => {
    const cur = row[f.k] ?? '';
    let inp;
    if (f.type === 'select') {
      const opts = f.opts.includes(cur) || cur === '' ? f.opts : [cur].concat(f.opts);
      if (f.other) {   // nilai di luar daftar (mis. hasil impor / tulis manual) tampil sebagai Others + teksnya
        const isOth = (cur !== '' && !f.opts.includes(cur)) || cur === f.other;
        const shown = isOth ? f.other : cur;
        inp = `<select class="inp" name="${f.k}"><option value="">Pilih...</option>${f.opts.map(o => `<option ${o === shown ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>` +
          `<input class="inp" name="${f.k}__other" type="text" placeholder="Tulis nama ${esc(f.label)}..." value="${esc(isOth && cur !== f.other ? cur : '')}" style="margin-top:8px;${isOth ? '' : 'display:none'}">`;
      } else
      inp = `<select class="inp" name="${f.k}"><option value="">Pilih...</option>${opts.map(o => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    } else {
      inp = `<input class="inp" name="${f.k}" type="${f.type}" ${f.type === 'number' ? 'min="0" step="1"' : ''} value="${esc(cur)}">`;
    }
    return `<div><label>${f.label}${f.req ? ' <i>*</i>' : ''}</label>${inp}</div>`;
  };
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.className = 'ed-ov';
    ov.innerHTML = `<form class="ed-box" role="dialog" aria-modal="true" novalidate>
      <h3>Edit Data ${esc(cfg.name)}</h3><div class="ed-sub">Ubah isian lalu simpan. Perubahan langsung tersimpan di database Supabase.</div>
      <div class="ed-grid">${cfg.fields.map(fld).join('')}</div>
      <div class="ed-warn"><b>Perhatian:</b> data lama akan <b>diganti</b> dengan isian baru di database dan tidak ada riwayat perubahan.</div>
      <div class="ed-act"><button type="button" class="btn" data-ed="no">Batal</button><button type="submit" class="btn accent" data-ed="yes">Simpan Perubahan</button></div></form>`;
    const done = v => { ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('mousedown', e => { if (e.target === ov) done(false); });
    ov.querySelector('[data-ed="no"]').addEventListener('click', () => done(false));
    const form = ov.querySelector('form');
    cfg.fields.filter(f => f.other).forEach(f => form.elements[f.k].addEventListener('change', () => {
      const o = form.elements[f.k + '__other'], on = form.elements[f.k].value === f.other;
      o.style.display = on ? '' : 'none'; if (!on) o.value = '';
    }));
    // Red Tag: Qty Rework diisi sama dengan Qty -> Remarks otomatis "close" (langsung terlihat di kotak Remarks)
    const rtAuto = () => {
      if (mod !== 'rt' || !form.elements.qty || !form.elements.qtyrework || !form.elements.remarks) return;
      const q = Number(form.elements.qty.value) || 0, w = Number(form.elements.qtyrework.value) || 0, rm = form.elements.remarks;
      if (q > 0 && w >= q && !/\bclose[d]?\b/i.test(rm.value)) rm.value = 'close';
    };
    ['qty', 'qtyrework'].forEach(k => { if (mod === 'rt' && form.elements[k]) form.elements[k].addEventListener('input', rtAuto); });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      rtAuto();
      const rec = {}; let bad = null;
      cfg.fields.forEach(f => {
        const el = form.elements[f.k]; el.style.borderColor = '';
        let v = el.value.trim();
        if (f.other && v === f.other) {
          const o = form.elements[f.k + '__other']; o.style.borderColor = ''; v = o.value.trim();
          if (!v) { o.style.borderColor = 'var(--red)'; bad = bad || o; }
        }
        if (f.req && !v) { el.style.borderColor = 'var(--red)'; bad = bad || el; }
        rec[f.k] = f.type === 'number' ? (Number(v) || 0) : v;
      });
      if (bad) { toast('Lengkapi semua field yang wajib diisi (*)', true); bad.focus(); return; }
      const btn = form.querySelector('[data-ed="yes"]'); btn.disabled = true; btn.textContent = 'Menyimpan…';
      // Red Tag: catat waktu perubahan dari aplikasi juga (tidak hanya trigger database), supaya tampil di Red Tag Terbaru & penanda biru
      if (mod === 'rt' && ['remarks', 'qty', 'qtyrework', 'reworkplan'].some(k => String(row[k] ?? '') !== String(rec[k] ?? ''))) { rec.remarks_updated_at = new Date().toISOString(); const cu = getUser(); if (cu && cu.role) rec.updated_by = cu.role; }   // updated_by = Admin / Engineering -> beda warna baris
      let err = await updateRow(mod, row._id, rec);
      if (err && rec.updated_by && /updated_by/i.test(err.message || '')) { delete rec.updated_by; err = await updateRow(mod, row._id, rec); }   // SQL 22 belum dijalankan
      if (err && rec.remarks_updated_at && /remarks_updated_at/i.test(err.message || '')) { delete rec.remarks_updated_at; err = await updateRow(mod, row._id, rec); }   // kolom belum ada di database
      if (err) { toast(err.message, true); btn.disabled = false; btn.textContent = 'Simpan Perubahan'; return; }
      toast('Perubahan ' + cfg.name + ' tersimpan ✔');
      done(true);
    });
    document.body.appendChild(ov);
    form.querySelector('input,select').focus();
  });
}

/* ---------- FORMAT EXCEL (dipakai Export DAN Import, supaya judul kolomnya sama) ---------- */
// FTQ memakai judul kolom file master FTQ; SCAR & Red Tag memakai label field di config.js
const XL_FTQ = [
  ['date', 'Date Occurred'], ['model', 'Model'], ['family', 'Harness Type (Main-Fam)'], ['subfamily', 'Harness Type (Sub-Fam)'], ['pn', 'P/N Harness'],
  ['shift', 'Shift'], ['posisi', 'Position'], ['problem', 'Problem Classification'], ['desc', 'Problem Description'],
  ['area', 'Area'], ['qty', 'Qty Defect'], ['root', 'Root Cause'], ['action', 'CA'], ['serial', 'No.Serial']
];
function xlColumns(mod) {
  if (mod === 'ftq') return XL_FTQ.map(([k, h]) => ({ k, h }));
  const cfg = MODULES[mod];
  return cfg.xl ? cfg.xl.map(([k, h]) => ({ k, h })) : cfg.fields.map(f => ({ k: f.k, h: f.label }));
}
// Kolom hitungan (kunci berawalan "_"): No. urut, Month & Years diambil dari tanggal. Dipakai tabel dashboard & export.
function decorate(rows) {
  rows.forEach((r, i) => {
    r._no = i + 1;
    const d = String(r.date || '');
    r._month = /^\d{4}-\d{2}/.test(d) ? MONTHS[+d.slice(5, 7) - 1] : '';
    r._year = /^\d{4}/.test(d) ? Number(d.slice(0, 4)) : '';
    if ('content' in r) {          // modul Rework: pecah project & jenis masalah
      r._projects = String(r.project || '').split(/[,;/&]+|\s+dan\s+/i).map(x => x.trim().toUpperCase()).filter(Boolean);
      r._jenis = String(r.content || '').replace(/\S*\d\S*/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
    }
  });
  return rows;
}

/* ---------- EXPORT EXCEL (SheetJS; fallback CSV bila offline) ---------- */
function exportExcel(mod, rows) {
  const cfg = MODULES[mod];
  const cols = xlColumns(mod);
  const val = (c, r) => {
    let v = r[c.k] ?? '';
    if (mod === 'ftq' && c.k === 'serial' && String(v).trim() === '') v = 'N/A';
    if (mod === 'ftq' && c.k === 'shift') { const m = /^Shift\s+(\d+)$/i.exec(String(v)); if (m) v = Number(m[1]); }
    return v;
  };
  decorate(rows);
  const fname = `${cfg.name.replace(/\s+/g, '_')}_${today()}`;
  // Format berjudul (Red Tag): baris 1 judul, baris 2 "DATE : ...", baris 3 header, lalu data
  if (cfg.xlTitle) {
    const latest = rows.reduce((m, r) => (r.date > m ? r.date : m), '');
    const dtxt = latest ? Number(latest.slice(8, 10)) + ' ' + MONTHS[+latest.slice(5, 7) - 1] + ' ' + latest.slice(0, 4) : '';
    const aoa = [[cfg.xlTitle], ['DATE : ' + dtxt], cols.map(c => c.h)].concat(rows.map(r => cols.map(c => val(c, r))));
    if (window.XLSX) {
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } }];
      ws['!cols'] = [6, 20, 16, 12, 16, 13, 56, 41, 15, 14, 14].map(w => ({ wch: w }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, cfg.xlSheet || cfg.name);
      XLSX.writeFile(wb, fname + '.xlsx');
    } else {
      const csv = aoa.map(l => l.map(x => '"' + String(x).replace(/"/g, '""') + '"').join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
      a.download = fname + '.csv';
      a.click();
      toast('Library Excel tidak termuat (offline) — file diunduh sebagai CSV', true);
    }
    return;
  }
  const data = rows.map(r => { const o = {}; cols.forEach(c => o[c.h] = val(c, r)); return o; });
  if (window.XLSX) {
    const ws = XLSX.utils.json_to_sheet(data, { header: cols.map(c => c.h) });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, cfg.name);
    XLSX.writeFile(wb, fname + '.xlsx');
  } else {
    const heads = cols.map(c => c.h);
    const csv = [heads.join(',')].concat(
      data.map(o => heads.map(h => '"' + String(o[h]).replace(/"/g, '""') + '"').join(','))
    ).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
    a.download = fname + '.csv';
    a.click();
    toast('Library Excel tidak termuat (offline) — file diunduh sebagai CSV', true);
  }
}

/* ---------- HALAMAN LOGIN (dipanggil dari index.html) ---------- */
// Email akun role Other (bisa diubah di config.js lewat ACCOUNTS.other.email)
const OTHER_EMAIL = (typeof ACCOUNTS !== 'undefined' && ACCOUNTS.other && ACCOUNTS.other.email) || 'other@qc-demo.com';

function initLogin() {
  if (getUser()) { location.replace(PAGE_MENU); return; }
  const app = $('#app');
  let role = 'admin';

  function render() {
    const acc = ACCOUNTS[role];
    app.innerHTML = `<div class="login-theme">${window.QCTheme ? QCTheme.btnHTML() : ''}</div><div class="login-wrap"><div class="login-card">
      <div class="shield">${shieldSVG}</div>
      <h1>QUALITY CONTROL FA</h1><div class="sub">Universe of Quality</div>
      <div class="field"><label class="lbl">Username / ID</label>
        <input class="inp" id="lg-user" autocomplete="username" placeholder="${acc.username ? esc(acc.username) : 'Nama Anda (bebas)'}"></div>
      <div class="field"><label class="lbl">Password</label>
        <input class="inp" id="lg-pass" type="password" autocomplete="current-password" ${role === 'other' ? 'placeholder="Password role Other (dari admin)"' : ''}></div>
      <label class="lbl">System Role Access</label>
      <div class="roles">${Object.keys(ROLE_LABEL).map(r => `<button type="button" class="role ${r === role ? 'active' : ''}" data-role="${r}">${ROLE_LABEL[r]}</button>`).join('')}</div>
      <div class="err" id="lg-err"></div>
      <button class="btn-primary" id="lg-btn">SECURE LOGIN</button>
      <div class="hint">${role === 'other' ? 'Role Other: hanya dapat melihat dashboard (perlu password dari admin).' : role === 'supervisor' ? 'Supervisor: lihat dashboard & download Excel.' : 'Akses penuh: input data, dashboard, download Excel.'}</div>
    </div></div>`;

    document.querySelectorAll('.role').forEach(b => b.addEventListener('click', () => {
      const keep = $('#lg-user').value;
      role = b.dataset.role;
      render();
      $('#lg-user').value = keep;
    }));
    $('#lg-btn').addEventListener('click', doLogin);
    app.querySelectorAll('.inp').forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); }));
    $('#lg-user').focus();
  }

  async function doLogin() {
    const u = $('#lg-user').value.trim();
    const p = $('#lg-pass').value;
    const a = ACCOUNTS[role];
    const err = $('#lg-err');
    const btn = $('#lg-btn');
    err.textContent = '';

    if (!sb) { err.textContent = 'Supabase belum dikonfigurasi (cek config.js & koneksi internet).'; return; }

    // Role Other: nama bebas, tapi tetap memakai password bersama (akun other@qc-demo.com di Supabase)
    if (role === 'other') {
      if (!u) { err.textContent = 'Isi nama Anda.'; return; }
      btn.disabled = true; btn.textContent = 'MEMERIKSA...';
      const r0 = await sb.auth.signInWithPassword({ email: OTHER_EMAIL, password: p });
      if (r0.error) { err.textContent = 'Password salah.'; btn.disabled = false; btn.textContent = 'SECURE LOGIN'; return; }
      const { data: pr } = await sb.from('qc_roles').select('role').eq('id', r0.data.user.id).maybeSingle();
      if (!pr || pr.role !== 'other') {
        await sb.auth.signOut();
        err.textContent = 'Akun ini tidak terdaftar sebagai Other.';
        btn.disabled = false; btn.textContent = 'SECURE LOGIN';
        return;
      }
      setUser({ name: u, role: 'other' });
      location.href = PAGE_MENU;
      return;
    }

    if (!sb) { err.textContent = 'Supabase belum dikonfigurasi (cek config.js & koneksi internet).'; return; }
    const norm = x => String(x).trim().replace(/\s+/g, ' ').toLowerCase();
    if (![a.username].concat(a.alias || []).some(n => norm(u) === norm(n))) { err.textContent = 'Username tidak sesuai untuk role ' + ROLE_LABEL[role] + '.'; return; }

    btn.disabled = true; btn.textContent = 'MEMERIKSA...';
    const resetBtn = () => { btn.disabled = false; btn.textContent = 'SECURE LOGIN'; };

    const { data, error } = await sb.auth.signInWithPassword({ email: a.email, password: p });
    if (error) { err.textContent = 'Username atau password salah.'; resetBtn(); return; }

    // Pastikan role di database sama dengan role yang dipilih
    const { data: prof } = await sb.from('qc_roles').select('role').eq('id', data.user.id).maybeSingle();
    if (!prof || prof.role !== role) {
      await sb.auth.signOut();
      err.textContent = 'Akun ini tidak terdaftar sebagai ' + ROLE_LABEL[role] + '.';
      resetBtn();
      return;
    }

    setUser({ name: a.username, role: role });
    location.href = PAGE_MENU;
  }

  render();
}

/* ---------- HALAMAN MENU (dipanggil dari menu.html) ---------- */
function initMenu() {
  const u = requireLogin();
  if (!u) return;
  document.body.classList.add('menu-glass');
  const canInput = PERM[u.role].input;
  const ICON = {
    ftq: '<path d="M6 4h12a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M9 2.5h6V6H9z"/><path d="m9 14 2 2 4-4"/>',
    scar: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4"/><path d="M12 17.2v.3"/>',
    rt: '<path d="M3 12V4h8l10 10-8 8L3 12z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
    rw: '<path d="M20 11a8 8 0 0 0-14-4"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14 4"/><path d="M20 20v-4h-4"/>'
  };
  const mods = ['ftq', 'scar', 'rt', 'rw'].filter(m => MODULES[m]);
  $('#app').innerHTML = topbar('', null) + `<div class="glass-page">
    <h1 class="gp-title">QUALITY CONTROL FA PORTAL</h1>
    <p class="gp-sub">Welcome, ${esc(u.name)} — pilih modul dengan benar</p>
    <div class="gp-grid">${mods.map(m => `<div class="gp-tile">
      <svg viewBox="0 0 24 24" class="gp-ico" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICON[m] || ''}</svg>
      <h3>${MODULES[m].name}</h3><p>${MODULES[m].desc}</p>
      <div class="gp-acts">${canInput ? `<button class="gp-btn" data-href="${pageInput(m)}">Data Input</button>` : ''}<button class="gp-btn main" data-href="${pageDash(m)}">Dashboard</button></div></div>`).join('')}
    </div>
    <div class="gp-foot">© 2026 Quality Control FA · Universe of Quality</div>
  </div>`;
  bindCommon();
}

/* ---------- Sorotan baris/kolom yang diklik di tabel ----------
   Klik sel di tabel mana pun -> baris + kolomnya disorot dan TETAP disorot walau kursor berpindah.
   Kembali normal hanya saat klik area lain (di luar isi tabel). Klik sel lain memindahkan sorotan. */
(function enableRowPick() {
  if (window.__rowPick) return;
  window.__rowPick = true;
  const st = document.createElement('style');
  st.textContent = `
    table tbody tr{cursor:pointer}
    table td.col-pick,table th.col-pick{background:#FFF4E0 !important}
    table tbody tr.row-pick>td{background:#FFE3B8 !important}
    table tbody tr.row-pick>td:first-child{box-shadow:inset 4px 0 0 var(--accent)}
    table tbody td.cell-pick{background:#FFC46B !important;font-weight:700;outline:2px solid var(--accent);outline-offset:-2px}`;
  (document.head || document.documentElement).appendChild(st);
  const clear = () => document.querySelectorAll('.row-pick,.col-pick,.cell-pick').forEach(e => e.classList.remove('row-pick', 'col-pick', 'cell-pick'));
  document.addEventListener('click', e => {
    const td = e.target && e.target.closest ? e.target.closest('tbody td') : null;
    if (!td || td.classList.contains('empty')) { clear(); return; }
    const tr = td.parentElement, table = td.closest('table'), idx = td.cellIndex;
    clear();
    tr.classList.add('row-pick');
    td.classList.add('cell-pick');
    table.querySelectorAll('tr').forEach(r => { const c = r.cells[idx]; if (c) c.classList.add('col-pick'); });
  });
})();

/* ---------- MENU ⋮ (titik tiga, kanan atas) + PENGATURAN ----------
   Isi: profil & hak akses, Input Data, Dashboard, Export / Import (sesuai role), Pengaturan, Logout. */
(function () {
  let pop = null;
  const E = v => String(v == null ? '' : v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mods = () => ['ftq', 'scar', 'rt', 'rw'].filter(m => typeof MODULES !== 'undefined' && MODULES[m]);

  function closeMenu() {
    if (pop) { pop.remove(); pop = null; }
    document.removeEventListener('mousedown', onDoc, true);
    document.removeEventListener('keydown', onKey, true);
  }
  const onDoc = e => { if (pop && !pop.contains(e.target) && !e.target.closest('[data-qk]')) closeMenu(); };
  const onKey = e => { if (e.key === 'Escape') closeMenu(); };

  function openMenu(btn) {
    if (pop) { closeMenu(); return; }
    const u = getUser(); if (!u) return;
    const p = PERM[u.role] || {};
    const canImp = u.role === 'input';
    const words = String(u.name || '').trim().split(/\s+/).filter(Boolean);
    const ini = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '??').replace(/[^A-Za-z0-9]/g, '').slice(0, 2)).toUpperCase() || '??';
    const onDash = !!document.querySelector('#f-export, #f-import');
    const perm = [['Input data', p.input], ['Export', p.export], ['Import', canImp], ['Hapus data', canImp]]
      .map(([t, ok]) => `<span class="${ok ? 'ok' : 'no'}">${ok ? '✓' : '✕'} ${t}</span>`).join('');
    const links = (pageFn, hash) => mods().map(m => `<button type="button" class="qk-sub-item" data-qk-go="${pageFn(m)}${hash || ''}">${E(MODULES[m].name)}</button>`).join('');
    const eiRows = mods().map(m => `<div class="qk-ei"><span>${E(MODULES[m].name)}</span>
        ${p.export ? `<button type="button" data-qk-go="${pageDash(m)}#export">Export</button>` : ''}${canImp ? `<button type="button" data-qk-go="${pageDash(m)}#import">Import</button>` : ''}</div>`).join('');
    const group = (id, ico, label, inner) => `<button type="button" class="qk-item" data-qk-grp="${id}"><span class="ic">${ico}</span>${label}<i>▸</i></button><div class="qk-sub" data-qk-sub="${id}" hidden>${inner}</div>`;

    pop = document.createElement('div');
    pop.className = 'qk-menu';
    pop.setAttribute('role', 'menu');
    pop.innerHTML = `
      <div class="qk-prof"><div class="avatar">${E(ini)}</div><div><b>${E(u.name)}</b><span>${E(ROLE_LABEL[u.role] || u.role)}</span></div></div>
      <div class="qk-perm">${perm}</div>
      <div class="qk-hr"></div>
      ${p.input ? group('input', '📝', 'Input Data', links(pageInput)) : ''}
      ${group('dash', '📊', 'Dashboard', links(pageDash))}
      ${(p.export || canImp) ? (onDash
        ? `<div class="qk-label">Export / Import (halaman ini)</div>
           ${p.export && document.querySelector('#f-export') ? '<button type="button" class="qk-item" data-qk-click="#f-export"><span class="ic">⬇</span>Export Excel</button>' : ''}
           ${canImp && document.querySelector('#f-import') ? '<button type="button" class="qk-item" data-qk-click="#f-import"><span class="ic">⬆</span>Import Excel</button>' : ''}`
        : group('ei', '⇅', 'Export / Import', eiRows)) : ''}
      <div class="qk-hr"></div>
      <button type="button" class="qk-item" data-qk-act="settings"><span class="ic">⚙</span>Pengaturan</button>
      <button type="button" class="qk-item danger" data-qk-act="logout"><span class="ic">⏻</span>Logout</button>`;
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect();
    pop.style.top = (r.bottom + 8) + 'px';
    pop.style.right = Math.max(8, document.documentElement.clientWidth - r.right) + 'px';

    pop.addEventListener('click', e => {
      const g = e.target.closest('[data-qk-grp]');
      if (g) {
        const sub = pop.querySelector('[data-qk-sub="' + g.dataset.qkGrp + '"]');
        const open = sub.hidden; sub.hidden = !open; g.classList.toggle('open', open);
        return;
      }
      const go = e.target.closest('[data-qk-go]');
      if (go) { location.href = go.dataset.qkGo; return; }
      const ck = e.target.closest('[data-qk-click]');
      if (ck) { const t = document.querySelector(ck.dataset.qkClick); closeMenu(); if (t) t.click(); return; }
      const act = e.target.closest('[data-qk-act]');
      if (act) { closeMenu(); if (act.dataset.qkAct === 'settings') openSettings(); else if (!window.qcLogoutGuard || window.qcLogoutGuard()) logout(); }
    });
    setTimeout(() => {
      document.addEventListener('mousedown', onDoc, true);
      document.addEventListener('keydown', onKey, true);
    }, 0);
  }

  function hiddenInfo() {
    const out = [];
    try {
      Object.keys(localStorage).filter(k => k.indexOf('qc_hidden_') === 0).forEach(k => {
        const n = (JSON.parse(localStorage.getItem(k)) || []).length, m = k.slice(10);
        if (n) out.push({ key: k, name: (MODULES[m] && MODULES[m].name) || m, n });
      });
    } catch (e) { /* abaikan */ }
    return out;
  }

  // Pengaturan tampilan bersama (tabel dashboard_view). Bila tabel belum ada -> kembali ke data lokal browser.
  async function hiddenShared() {
    try {
      if (typeof sb === 'undefined' || !sb) return null;
      const { data, error } = await sb.from('dashboard_view').select('module,hidden');
      if (error) return null;
      return (data || []).filter(d => (d.hidden || []).length).map(d => ({ key: d.module, name: (MODULES[d.module] && MODULES[d.module].name) || d.module, n: d.hidden.length }));
    } catch (e) { return null; }
  }

  function openSettings() {
    const th = QCTheme.get(), z = QCTheme.getZoom();
    const eng = (getUser() || {}).role === 'input';
    const hid = [];
    const ov = document.createElement('div');
    ov.className = 'qs-overlay';
    const seg = (name, opts, cur) => `<div class="qs-seg">${opts.map(([v, t]) => `<button type="button" class="${String(v) === String(cur) ? 'on' : ''}" data-qs-${name}="${v}">${t}</button>`).join('')}</div>`;
    ov.innerHTML = `<div class="qs-box" role="dialog" aria-label="Pengaturan">
      <h3>⚙ Pengaturan</h3>
      <div class="qs-row"><div><b>Tema</b><small>Mode terang atau gelap</small></div>${seg('theme', [['light', '☀ Terang'], ['dark', '🌙 Gelap']], th)}</div>
      <div class="qs-row"><div><b>Ukuran teks</b><small>Memperbesar seluruh tampilan</small></div>${seg('zoom', [[1, 'Normal'], [1.1, 'Besar'], [1.25, 'Lebih besar']], z)}</div>
      ${eng
        ? `<div class="qs-row col"><div><b>Data yang disembunyikan</b><small>Dari tombol Hapus Data di dashboard. Berlaku untuk semua role; database tidak berubah.</small></div><div id="qs-hid"><span class="qs-none">Memuat…</span></div></div>`
        : `<div class="qs-row col"><div><b>Tampilan dashboard</b><small>Data yang disembunyikan, batas defect, dan tampilan dari file mengikuti pengaturan Engineering.</small></div></div>`}
      <div class="qs-foot"><button type="button" class="btn accent" data-qs-close>Selesai</button></div>
    </div>`;
    document.body.appendChild(ov);
    let shared = false;
    const paint = list => {
      const box = ov.querySelector('#qs-hid'); if (!box) return;
      box.innerHTML = list.length ? list.map(h => `<div class="qs-hid"><span>${E(h.name)}</span><b>${h.n.toLocaleString('id-ID')} baris</b></div>`).join('') + '<button type="button" class="btn" data-qs-showall>Tampilkan kembali semua</button>' : '<span class="qs-none">Tidak ada data yang disembunyikan.</span>';
    };
    if (eng) hiddenShared().then(l => { shared = l !== null; paint(shared ? l : hiddenInfo()); });
    const close = () => { ov.remove(); document.removeEventListener('keydown', esc, true); };
    const esc = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc, true);
    ov.addEventListener('click', e => {
      if (e.target === ov || e.target.closest('[data-qs-close]')) { close(); return; }
      const t = e.target.closest('[data-qs-theme]'), zb = e.target.closest('[data-qs-zoom]');
      if (t) { QCTheme.set(t.dataset.qsTheme); ov.querySelectorAll('[data-qs-theme]').forEach(b => b.classList.toggle('on', b === t)); }
      if (zb) { QCTheme.setZoom(parseFloat(zb.dataset.qsZoom)); ov.querySelectorAll('[data-qs-zoom]').forEach(b => b.classList.toggle('on', b === zb)); }
      if (e.target.closest('[data-qs-showall]')) {
        const done = () => { ov.querySelector('#qs-hid').innerHTML = '<span class="qs-none">Semua data akan tampil kembali. Memuat ulang…</span>'; setTimeout(() => location.reload(), 600); };
        if (shared) {
          sb.from('dashboard_view').update({ hidden: [], updated_by: (getUser() || {}).name, updated_at: new Date().toISOString() }).neq('module', '').then(done);
        } else { hiddenInfo().forEach(h => localStorage.removeItem(h.key)); done(); }
      }
    });
  }

  document.addEventListener('click', e => { const b = e.target.closest('[data-qk]'); if (b) openMenu(b); });
  window.openSettings = openSettings;
})();