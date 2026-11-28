/* defect.js — menu Input Defect (input-defect.html)
   Alur: scan barcode harness (kamera / scanner / ketik) = Part Number -> Model, Family, Harness Name dari master Red Tag
   -> operator mengisi defect -> Submit -> masuk ANTREAN di tablet -> terkirim ke tabel ftq (tampil di Dashboard FTQ).
   Saat internet putus antrean tetap tersimpan di tablet dan terkirim otomatis begitu online lagi (offline.js).
   Semua role boleh membuka menu ini. Kotak Root Cause & Corrective Action hanya untuk Supervisor dan Engineering
   (PERM[role].rootcause di config.js). Role Other (operator) wajib mengisi nama operator + shift tiap shift. */
(function () {
  const user = requireLogin();
  if (!user) return;
  const perm = PERM[user.role];
  if (!perm.defect) { alert('Role ' + ROLE_LABEL[user.role] + ' tidak punya akses Input Defect.'); location.replace(PAGE_MENU); return; }
  const isOp = user.role === 'other';

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* tanpa SW tetap jalan, hanya tidak bisa dibuka offline */ });

  const ftq = MODULES.ftq;
  const FAMILIES = ['Engine', 'Body', 'Small', 'IP', 'Other'];
  const MODELS = ['VF5', 'VF5NP', 'VF6', 'VF6 RHD', 'VF7', 'VF7 RHD', 'VF8', 'VF8NP', 'VF9', 'VFWild', 'Minivan'];   // dipakai bila PN tidak ada di database
  const MODEL_ALIAS = { 'mini van': 'Minivan' };                                                                      // samakan dengan penulisan di data FTQ
  const SHIFT_KEY = 'qc_shift', SHIFT_HOURS = 8;       // nama operator + shift berlaku 8 jam atau sampai "Ganti"
  const CAM_KEY = 'qc_autocam';
  const MASTER_STALE_MS = 6 * 3600 * 1000;

  /* ---------- helper ---------- */
  const norm = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  const key = v => norm(v).toLowerCase();
  const stripNo = v => norm(v).replace(/^\d+\s*[.)\-:]\s*/, '');                       // '1. Body' -> 'Body'
  const escLike = v => v.replace(/[\\%_]/g, m => '\\' + m);
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } };
  const uuid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const timeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r({ message: 'timeout', __timeout: true }), ms))]);
  const isNetErr = e => !!e && (e.__timeout || /failed to fetch|networkerror|network request failed|load failed|timeout|abort|fetch/i.test(e.message || ''));
  const hhmm = ts => { const d = new Date(ts); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

  // Area otomatis dari tulisan defect: ambil kode lokasi/konektor, mis. "Missing Connector C234" -> "C234"
  const CODE_RE = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z]{1,3}\d[A-Z0-9-]*\b/gi;
  function extractArea(text) {
    const out = [];
    (String(text || '').match(CODE_RE) || []).forEach(t => {
      if (/^(cav|clip)/i.test(t)) return;                  // "cav8" / "clip5" bukan kode area
      const u = t.toUpperCase();
      if (!out.includes(u)) out.push(u);
    });
    return out.join(', ');
  }

  /* ---------- cari harness: salinan di tablet dulu, bila tidak ada & online -> langsung ke database Red Tag ---------- */
  async function fromMaster(cands) {
    for (const c of cands) {
      const { data, error } = await sb.from('master_part').select('pn,model,family,description').eq('pn_key', key(c)).maybeSingle();
      if (error) return null;                               // tabel master belum ada / tidak bisa dibaca -> lanjut ke tabel redtag
      if (data) return { pn: data.pn, harness: data.description || '', model: data.model || '', family: data.family || '' };
    }
    return null;
  }
  async function fromRedtag(cands) {
    for (const c of cands) {
      const { data, error } = await sb.from('redtag').select('pn,harness,project,family').ilike('pn', escLike(c)).order('id', { ascending: false }).limit(1);
      if (error) return null;
      if (data && data.length) { const r = data[0]; return { pn: r.pn, harness: r.harness || '', model: r.project || '', family: stripNo(r.family) }; }
    }
    return null;
  }
  async function liveLookup(cands) {
    let h = await fromMaster(cands);
    if (!h || !h.model || !h.family || !h.harness) {       // lengkapi bagian yang kosong dari tabel redtag
      const r = await fromRedtag(h ? [h.pn] : cands);
      if (r) h = h ? { pn: h.pn, harness: h.harness || r.harness, model: h.model || r.model, family: h.family || r.family } : r;
    }
    return h;
  }
  async function lookup(raw) {
    // isi barcode bisa memuat teks tambahan: coba seluruh isi, lalu tiap potongan (dipisah spasi , ; |)
    const cands = [...new Set([norm(raw)].concat(norm(raw).split(/[\s,;|]+/)).filter(Boolean))];
    let h = null;
    try { h = await QCOff.localLookup(cands); } catch (e) { console.warn('cache master:', e); }
    if (!h && navigator.onLine !== false && sb) {
      try { h = await Promise.race([liveLookup(cands), new Promise(r => setTimeout(() => r(null), 6000))]); } catch (e) { h = null; }
    }
    if (h) h.model = MODEL_ALIAS[key(h.model)] || h.model;
    return h;
  }

  /* ---------- tampilan ---------- */
  if (!document.getElementById('df-style')) {
    const st = document.createElement('style'); st.id = 'df-style';
    st.textContent = `.df-scan{background:var(--soft);border:1px solid #fed7aa;border-radius:12px;padding:20px 22px;margin-bottom:22px}
      .df-scan>label{display:block;font-size:13px;font-weight:700;color:var(--accent-d);margin-bottom:8px}
      .df-row{display:flex;gap:10px}
      .df-row .inp{font-size:18px;height:50px;border:2px solid var(--accent);font-family:"JetBrains Mono",Consolas,Menlo,monospace;letter-spacing:.4px}
      .df-row .btn{height:50px;padding:0 20px;white-space:nowrap}
      .df-msg{font-size:13px;margin-top:10px;min-height:18px;line-height:1.5}.df-ok{color:#15803d}.df-bad{color:#b91c1c}.df-warn{color:#b45309}
      #df-fs{border:0;min-width:0}
      #df-fs:disabled{opacity:.45}
      .df-wide{grid-column:1/-1}
      .df-lock{background:#f3f4f6 !important;pointer-events:none;color:#374151}
      .df-note{font-size:12px;color:var(--muted);margin-top:5px;line-height:1.4}
      .df-sec{grid-column:1/-1;border-top:1px dashed var(--line);padding-top:16px;margin-top:6px;font-weight:700;font-size:14px;color:var(--accent-d)}
      textarea.inp{height:auto;resize:vertical;line-height:1.45;padding-top:9px;padding-bottom:9px}
      .df-bar{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;background:#fafafa;border:1px solid var(--line);border-radius:12px;padding:10px 16px;margin-bottom:16px;font-size:13px}
      .df-bar .btn{padding:5px 12px;font-size:12px}
      .df-pill{display:inline-flex;align-items:center;gap:6px;font-weight:700;border-radius:999px;padding:4px 12px;font-size:12px}
      .df-pill i{width:9px;height:9px;border-radius:50%;display:inline-block;background:currentColor}
      .df-pill.on{background:#ecfdf3;color:#15803d}.df-pill.off{background:#fef2f2;color:#b91c1c}
      .df-bar .grow{flex:1}.df-bar .mut{color:var(--muted)}
      #df-queue{margin-bottom:22px;display:none}
      #df-queue .head{padding:14px 18px;font-size:15px}
      .df-cam-ov{position:fixed;inset:0;background:rgba(17,24,39,.7);z-index:95;display:flex;align-items:center;justify-content:center;padding:16px}
      .df-cam-box{width:min(560px,100%);background:var(--panel);border-radius:14px;padding:20px 22px;max-height:95vh;overflow:auto}
      .df-cam-box h3{font-size:16px;margin-bottom:12px}
      #df-reader{width:100%;min-height:200px;background:#111;border-radius:10px;overflow:hidden}
      .df-cam-box .btn{margin-top:14px}
      .df-shift-ov{position:fixed;inset:0;background:rgba(17,24,39,.55);z-index:96;display:flex;align-items:center;justify-content:center;padding:16px}
      .df-shift-box{width:min(440px,100%);background:var(--panel);border-radius:14px;padding:24px 26px}
      .df-shift-box h3{font-size:18px;margin-bottom:4px}.df-shift-box p{color:var(--muted);font-size:13px;margin-bottom:16px}
      .df-shift-box label{display:block;color:var(--muted);font-size:13px;margin:12px 0 6px}
      .df-shift-box .acts{display:flex;gap:10px;justify-content:flex-end;margin-top:20px}
      @media(max-width:560px){.df-row{flex-direction:column}.df-row .btn{height:42px}}
      #recent .tbl-scroll{max-height:380px;overflow:auto}
      #recent thead th{position:sticky;top:0;z-index:2;background:var(--panel);box-shadow:0 1px 0 var(--line)}`;
    document.head.appendChild(st);
  }

  const opt = (arr, cur) => arr.map(o => `<option${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join('');
  const sel = (name, arr) => `<select class="inp" name="${name}"><option value="">Pilih...</option>${opt(arr)}</select>`;
  const rcBlock = perm.rootcause ? `
        <div class="df-sec">Analisa — Supervisor / Engineering</div>
        <div class="df-wide"><label>Root Cause</label><textarea class="inp" name="root" rows="3" placeholder="Penyebab defect…"></textarea></div>
        <div class="df-wide"><label>Corrective Action</label><textarea class="inp" name="action" rows="3" placeholder="Tindakan perbaikan…"></textarea></div>` : '';

  $('#app').innerHTML = topbar('Input Defect', { label: 'Dashboard FTQ', href: pageDash('ftq') }) + `<div class="page">
    <div class="df-bar" id="df-bar">
      <span class="df-pill on" id="df-net"><i></i><span>Online</span></span>
      <span id="df-qinfo">Antrean: 0</span><button type="button" class="btn" id="df-flush">Kirim sekarang</button>
      ${isOp ? '<span id="df-op" class="mut"></span><button type="button" class="btn" id="df-chg">Ganti operator / shift</button>' : ''}
      <span class="grow"></span>
      <span class="mut" id="df-master">Master PN: memuat…</span><button type="button" class="btn" id="df-msync">Perbarui</button>
      ${isOp ? '<label class="mut" style="display:flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" id="df-auto"> Buka kamera otomatis</label>' : ''}
    </div>

    <div class="df-scan">
      <label for="df-scan">1. Scan Barcode Harness</label>
      <div class="df-row">
        <input class="inp" id="df-scan" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Arahkan scanner ke barcode harness…" autofocus>
        <button type="button" class="btn accent" id="df-cam">📷 Scan Kamera</button>
        <button type="button" class="btn accent" id="df-find">Cari</button>
        <button type="button" class="btn" id="df-reset">Scan Ulang</button>
      </div>
      <div class="df-msg" id="df-msg">Scanner mengetik isi barcode lalu menekan Enter. Bisa juga ketik Part Number manual, lalu Enter.</div>
    </div>

    <form class="form-card" id="frm" novalidate>
      <div class="fh"><h3>2. Data Defect</h3><span><b>*</b> wajib diisi</span></div>
      <fieldset id="df-fs" disabled><div class="grid3">
        <div><label>Part Number (dari scan)</label><input class="inp df-lock" name="pn" readonly tabindex="-1"></div>
        <div><label>Model <i>*</i></label><select class="inp" name="model"><option value="">—</option></select></div>
        <div><label>Family <i>*</i></label><select class="inp" name="family"><option value="">—</option></select></div>
        <div class="df-wide"><label>Harness Name</label><input class="inp df-lock" name="harness" readonly tabindex="-1"></div>

        <div><label>Tanggal (otomatis saat scan)</label><input class="inp df-lock" name="date" type="date" readonly tabindex="-1"></div>
        <div><label>Shift <i>*</i></label>${sel('shift', DEFECT_SHIFTS)}</div>
        <div><label>Position <i>*</i></label>${sel('posisi', DEFECT_POSITIONS)}</div>

        <div><label>Problem <i>*</i></label>${sel('problem', DEFECT_PROBLEMS)}</div>
        <div><label>Qty Defect <i>*</i></label><input class="inp" name="qty" type="number" min="1" step="1" inputmode="numeric" placeholder="Jumlah"></div>
        <div><label>No. Serial</label><input class="inp" name="serial" autocomplete="off" placeholder="Kosongkan bila tidak ada (jadi N/A)"></div>

        <div class="df-wide"><label>Defect <i>*</i></label><input class="inp" name="desc" autocomplete="off" placeholder="Contoh: Missing Connector C234">
          <div class="df-note">Tulis defect-nya; Area terisi otomatis dari kode di tulisan ini.</div></div>
        <div><label>Area <i>*</i></label><input class="inp" name="area" autocomplete="off" placeholder="Otomatis, mis. C234">
          <div class="df-note" id="df-area-note"></div></div>
        <div><label>Sub Family</label><input class="inp" name="subfamily" list="df-sub" autocomplete="off" placeholder="Ketik sub family">
          <datalist id="df-sub">${ftq.fields.find(f => f.k === 'subfamily').opts.filter(o => o !== 'Others').map(o => `<option value="${esc(o)}">`).join('')}</datalist></div>
        ${rcBlock}
      </div>
      <div class="form-actions">
        <button type="submit" class="btn accent" id="df-submit">Submit Defect</button>
        <div class="sp"></div>
        <button type="button" class="btn" data-href="${PAGE_MENU}">← Kembali ke Menu</button>
      </div></fieldset>
    </form>

    <div class="tbl-card" id="df-queue"></div>
    <div class="section-title"><span>Defect Terbaru (FTQ)</span></div>
    <div class="tbl-card" id="recent"></div>
  </div>`;
  bindCommon();

  const frm = $('#frm'), scanEl = $('#df-scan'), msgEl = $('#df-msg'), fs = $('#df-fs');
  const modelEl = frm.elements.model, familyEl = frm.elements.family, areaEl = frm.elements.area, descEl = frm.elements.desc, shiftEl = frm.elements.shift;
  let scanDate = '', areaTouched = false, sess = null, pendingN = 0;

  const say = (t, cls) => { msgEl.className = 'df-msg ' + (cls || ''); msgEl.textContent = t; };
  const setSelect = (el, arr, val, lock) => {
    const list = val && !arr.includes(val) ? [val].concat(arr) : arr;    // nilai dari database yang belum ada di daftar tetap ditampilkan
    el.innerHTML = '<option value="">Pilih...</option>' + opt(list, val);
    el.value = val || '';
    el.classList.toggle('df-lock', !!lock);
    el.tabIndex = lock ? -1 : 0;
  };

  /* ---------- operator + shift (khusus role Other; ditanya tiap shift) ---------- */
  const readShift = () => { try { const s = JSON.parse(lsGet(SHIFT_KEY)); if (s && s.name && s.shift && Date.now() - s.ts < SHIFT_HOURS * 3600e3) return s; } catch (e) { /* abaikan */ } return null; };
  function paintOp() { const el = $('#df-op'); if (el) el.innerHTML = sess ? 'Operator: <b>' + esc(sess.name) + '</b> · ' + esc(sess.shift) : '<b style="color:#b91c1c">Belum ada operator</b>'; }
  function askShift(forced) {
    return new Promise(resolve => {
      let last = {}; try { last = JSON.parse(lsGet(SHIFT_KEY)) || {}; } catch (e) { /* abaikan */ }
      const ov = document.createElement('div');
      ov.className = 'df-shift-ov';
      ov.innerHTML = `<form class="df-shift-box" novalidate><h3>Mulai Shift</h3><p>Isi nama operator dan shift. Data defect yang diinput akan memakai nama dan shift ini.</p>
        <label>Nama Operator <b style="color:var(--orange)">*</b></label><input class="inp" name="nm" autocomplete="off" value="${esc(last.name || (user.name && user.name !== 'Other' ? user.name : ''))}" placeholder="Nama Anda">
        <label>Shift <b style="color:var(--orange)">*</b></label><select class="inp" name="sh"><option value="">Pilih...</option>${opt(DEFECT_SHIFTS, last.shift)}</select>
        <div class="df-msg df-bad" style="min-height:16px;margin-top:8px"></div>
        <div class="acts">${forced ? '' : '<button type="button" class="btn" data-x="no">Batal</button>'}<button type="submit" class="btn accent">Mulai</button></div></form>`;
      document.body.appendChild(ov);
      const f = ov.querySelector('form');
      const done = v => { ov.remove(); resolve(v); };
      const no = ov.querySelector('[data-x=no]'); if (no) no.addEventListener('click', () => done(null));
      f.addEventListener('submit', e => {
        e.preventDefault();
        const nm = norm(f.elements.nm.value), sh = f.elements.sh.value;
        if (!nm || !sh) { ov.querySelector('.df-msg').textContent = 'Isi nama operator dan pilih shift.'; return; }
        const s = { name: nm, shift: sh, ts: Date.now() };
        lsSet(SHIFT_KEY, JSON.stringify(s));
        done(s);
      });
      (f.elements.nm.value ? f.elements.sh : f.elements.nm).focus();
    });
  }
  async function ensureShift() {
    if (!isOp) return true;
    if (!sess || !readShift()) { const s = await askShift(true); if (s) { sess = s; paintOp(); } }
    return !!sess;
  }

  function clearForm() {
    frm.reset();
    scanDate = ''; areaTouched = false;
    setSelect(modelEl, MODELS, '', false); setSelect(familyEl, FAMILIES, '', false);
    shiftEl.classList.remove('df-lock'); shiftEl.tabIndex = 0;
    $('#df-area-note').textContent = '';
    fs.disabled = true;
  }
  function openForm(h, manual) {
    clearForm();
    scanDate = today();                                   // tanggal = hari saat scan
    frm.elements.date.value = scanDate;
    frm.elements.pn.value = h.pn;
    frm.elements.harness.value = h.harness || (manual ? '(tidak ada di database)' : '');
    setSelect(modelEl, MODELS, h.model, !!h.model);       // terkunci bila berasal dari database
    setSelect(familyEl, FAMILIES, h.family, !!h.family);
    if (isOp && sess) { shiftEl.value = sess.shift; shiftEl.classList.add('df-lock'); shiftEl.tabIndex = -1; }   // shift mengikuti sesi operator
    fs.disabled = false;
    (isOp ? frm.elements.posisi : shiftEl).focus();
  }

  /* ---------- scan ---------- */
  let busy = false;
  async function doScan() {
    const raw = norm(scanEl.value);
    if (!raw || busy) return;
    busy = true;
    try {
      if (!(await ensureShift())) { say('Isi nama operator dan shift dulu.', 'df-warn'); busy = false; return; }
      say('Mencari harness…');
      const h = await lookup(raw);
      if (h) {
        openForm(h, false);
        say('✔ Ditemukan: ' + h.pn + (h.harness ? ' — ' + h.harness : '') + '. Lengkapi data defect di bawah.', 'df-ok');
      } else {
        openForm({ pn: raw, harness: '', model: '', family: '' }, true);
        say('Part Number "' + raw + '" tidak ada di database Red Tag' + (navigator.onLine === false ? ' (offline: data master di tablet bisa belum yang terbaru)' : '') + '. Pilih Model dan Family manual, atau Scan Ulang bila salah baca.', 'df-warn');
      }
    } catch (e) {
      console.error(e); say('Gagal mencari: ' + (e.message || e), 'df-bad');
    }
    busy = false;
  }
  scanEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doScan(); } });
  $('#df-find').addEventListener('click', doScan);
  $('#df-reset').addEventListener('click', () => { clearForm(); scanEl.value = ''; say('Siap scan.'); scanEl.focus(); });
  // Scanner mengetik walau kursor tidak di kotak scan -> arahkan ke kotak scan
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1) return;
    if (/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(document.activeElement && document.activeElement.tagName)) return;
    scanEl.focus();
  });

  /* ---------- scan pakai kamera (tablet / HP). Perlu HTTPS (GitHub Pages sudah HTTPS) dan izin kamera ---------- */
  let camOpen = false;
  async function openCamera(auto) {
    if (camOpen) return;
    if (!window.Html5Qrcode) { if (!auto) toast('Library kamera belum tersimpan di tablet — buka halaman ini sekali saat online.', true); return; }
    camOpen = true;
    const ov = document.createElement('div');
    ov.className = 'df-cam-ov';
    ov.innerHTML = '<div class="df-cam-box"><h3>Arahkan kamera ke barcode harness</h3><div id="df-reader"></div>' +
      '<div class="df-msg" id="df-cam-msg">Membuka kamera…</div><button type="button" class="btn" id="df-cam-close">Tutup</button></div>';
    document.body.appendChild(ov);
    const qr = new Html5Qrcode('df-reader');
    let done = false;
    const close = async () => { try { if (qr.isScanning) await qr.stop(); qr.clear(); } catch (e) { /* abaikan */ } ov.remove(); camOpen = false; };
    ov.querySelector('#df-cam-close').addEventListener('click', close);
    try {
      await qr.start({ facingMode: 'environment' },
        { fps: 10, qrbox: (w, h) => ({ width: Math.floor(w * 0.85), height: Math.floor(Math.min(h, w) * 0.45) }), experimentalFeatures: { useBarCodeDetectorIfSupported: true } },
        async text => { if (done) return; done = true; scanEl.value = text; await close(); doScan(); },
        () => { /* belum terbaca: abaikan */ });
      const m = ov.querySelector('#df-cam-msg'); if (m) m.textContent = 'Dekatkan barcode ke kotak; terbaca otomatis.';
    } catch (e) {
      const m = ov.querySelector('#df-cam-msg');
      if (m) { m.className = 'df-msg df-bad'; m.textContent = 'Kamera tidak bisa dibuka: ' + (e && e.message || e) + ' — izinkan akses kamera di browser (alamat harus https).'; }
    }
  }
  $('#df-cam').addEventListener('click', () => openCamera(false));
  const autoOn = () => isOp && lsGet(CAM_KEY) !== '0';
  const autoCamera = () => { if (autoOn() && fs.disabled && !camOpen && !document.querySelector('.df-shift-ov')) openCamera(true); };

  /* ---------- Area otomatis dari tulisan defect ---------- */
  const noteEl = $('#df-area-note');
  descEl.addEventListener('input', () => {
    if (areaTouched) return;
    areaEl.value = extractArea(descEl.value);
    noteEl.textContent = descEl.value.trim() && !areaEl.value ? 'Kode area tidak terdeteksi — isi manual.' : '';
    noteEl.style.color = noteEl.textContent ? '#b45309' : '';
  });
  areaEl.addEventListener('input', () => { areaTouched = areaEl.value.trim() !== ''; if (!areaTouched) { areaEl.value = ''; descEl.dispatchEvent(new Event('input')); } });

  /* ---------- status online + antrean ---------- */
  function paintNet() {
    const on = navigator.onLine !== false, p = $('#df-net');
    p.className = 'df-pill ' + (on ? 'on' : 'off');
    p.lastChild.textContent = on ? 'Online' : 'Offline — data disimpan di tablet';
  }
  async function refreshQueue() {
    let q = []; try { q = await QCOff.queueList(); } catch (e) { console.warn(e); }
    pendingN = q.length;
    $('#df-qinfo').innerHTML = pendingN ? 'Belum terkirim: <b style="color:#b45309">' + pendingN + ' defect</b>' : 'Semua defect sudah terkirim';
    $('#df-flush').style.display = pendingN ? '' : 'none';
    const box = $('#df-queue');
    if (!pendingN) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.style.display = 'block';
    box.innerHTML = '<div class="head">Antrean belum terkirim</div><div class="tbl-scroll"><table><thead><tr><th>Jam</th><th>Operator</th><th>PN</th><th>Defect</th><th>Qty</th><th>Status</th><th></th></tr></thead><tbody>' +
      q.map(it => `<tr><td class="mono">${hhmm(it.ts)}</td><td>${esc(it.rec.owner)}</td><td>${esc(it.rec.pn)}</td><td>${esc(it.rec.desc)}</td><td class="mono">${esc(it.rec.qty)}</td>` +
        `<td>${it.error ? '<span style="color:#b91c1c">Gagal: ' + esc(it.error) + '</span>' : '<span style="color:#b45309">Menunggu kirim</span>'}</td>` +
        `<td><button type="button" class="btn danger" style="padding:4px 10px" data-qdel="${esc(it.id)}">Hapus</button></td></tr>`).join('') + '</tbody></table></div>';
    box.querySelectorAll('[data-qdel]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Hapus defect ini dari antrean? Data belum terkirim akan hilang.')) return;
      await QCOff.queueRemove(b.dataset.qdel); await refreshQueue();
    }));
  }

  // Kirim antrean ke Supabase. Berhenti bila jaringan gagal; yang ditolak server diberi catatan error dan dicoba lagi nanti.
  let flushing = false;
  async function flush(manual) {
    if (flushing) return;
    if (navigator.onLine === false) { if (manual) toast('Masih offline — akan terkirim otomatis saat internet kembali.', true); return; }
    if (!dbReady()) return;
    flushing = true;
    let sent = 0, stop = '';
    try {
      for (const it of await QCOff.queueList()) {
        const err = await timeout(insertRow('ftq', it.rec), 15000);
        if (!err || err.code === '23505') { await QCOff.queueRemove(it.id); sent++; continue; }     // 23505 = client_id sudah ada = sudah terkirim sebelumnya
        if (isNetErr(err)) { stop = 'net'; break; }
        it.error = /column .*client_id|client_id/i.test(err.message || '') ? 'jalankan 19-offline-defect.sql di Supabase' : (err.message || 'ditolak server');
        await QCOff.queueSave(it);
        if (err.code === '42501' || /jwt|row-level|permission/i.test(err.message || '')) { stop = 'auth'; break; }
      }
    } catch (e) { console.error(e); stop = 'net'; }
    flushing = false;
    await refreshQueue();
    if (sent) { toast(sent + ' defect terkirim & masuk Dashboard FTQ ✔'); showRecent(); }
    else if (manual && stop === 'net') toast('Belum bisa terhubung ke server — dicoba lagi otomatis.', true);
    else if (manual && stop === 'auth') toast('Sesi login habis / tidak ada izin. Login ulang saat online (antrean tetap aman).', true);
  }
  $('#df-flush').addEventListener('click', () => flush(true));
  setInterval(() => { if (pendingN && navigator.onLine !== false) flush(false); }, 30000);

  /* ---------- master Part Number di tablet ---------- */
  async function paintMaster() {
    let m = null; try { m = await QCOff.masterMeta(); } catch (e) { /* abaikan */ }
    $('#df-master').textContent = m ? 'Master PN di tablet: ' + m.n.toLocaleString('id-ID') + ' · diperbarui ' + new Date(m.ts).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Master PN belum diunduh — buka sekali saat online';
    return m;
  }
  async function syncMaster(manual) {
    if (navigator.onLine === false || !sb) { if (manual) toast('Offline — master diperbarui saat online.', true); return; }
    $('#df-master').textContent = 'Master PN: mengunduh…';
    let r; try { r = await timeout(QCOff.syncMaster(), 60000); } catch (e) { r = { ok: false, msg: e.message }; }
    if (r && r.__timeout) r = { ok: false, msg: 'timeout' };
    await paintMaster();
    if (manual) toast(r.ok ? 'Master PN diperbarui (' + r.n.toLocaleString('id-ID') + ' PN) ✔' : 'Gagal memperbarui master: ' + (r.msg || ''), !r.ok);
  }
  $('#df-msync').addEventListener('click', () => syncMaster(true));

  /* ---------- Defect terbaru (butuh internet) ---------- */
  async function showRecent() {
    const el = $('#recent');
    if (navigator.onLine === false || !sb) { el.innerHTML = '<div class="empty" style="padding:20px;text-align:center">Offline — daftar defect terbaru tampil saat internet tersedia.</div>'; return; }
    const rows = await loadRecent('ftq', 10);
    el.innerHTML = renderTable(ftq, rows, canDelete() ? { del: true, edit: true } : undefined);
    el.querySelectorAll('button[data-edit]').forEach(b => b.addEventListener('click', async () => {
      const row = rows.find(r => String(r._id) === b.dataset.edit);
      if (row && canEdit() && await editRow('ftq', row)) await showRecent();
    }));
    el.querySelectorAll('button[data-del]').forEach(b => b.addEventListener('click', async () => {
      const row = rows.find(r => String(r._id) === b.dataset.del);
      if (!row || !canDelete()) return;
      if (!canPermDelete()) { adminDeleteNotice(); return; }
      if (!(await confirmDelete('ftq', [row]))) return;
      b.disabled = true;
      const { error } = await deleteRows('ftq', [row._id]);
      toast(error ? error.message : 'Data FTQ dihapus dari database ✔', !!error);
      await showRecent();
    }));
  }

  /* ---------- Submit: simpan ke antrean tablet, lalu kirim ---------- */
  frm.addEventListener('submit', async e => {
    e.preventDefault();
    const v = n => frm.elements[n] ? frm.elements[n].value.trim() : '';
    let bad = null;
    ['model', 'family', 'shift', 'posisi', 'problem', 'desc', 'area', 'qty'].forEach(n => {
      const el = frm.elements[n]; el.style.borderColor = '';
      if (!v(n)) { el.style.borderColor = 'var(--red)'; bad = bad || el; }
    });
    const qty = Number(v('qty'));
    if (!bad && (!Number.isInteger(qty) || qty < 1)) { frm.elements.qty.style.borderColor = 'var(--red)'; bad = frm.elements.qty; }
    if (bad || !scanDate || !v('pn')) { toast('Lengkapi semua field yang wajib diisi (*)', true); if (bad) bad.focus(); return; }
    if (!(await ensureShift())) { toast('Isi nama operator dan shift dulu.', true); return; }

    const rec = {
      date: scanDate, model: v('model'), family: v('family'), pn: v('pn'), shift: isOp ? sess.shift : v('shift'), posisi: v('posisi'),
      problem: v('problem'), desc: v('desc'), area: v('area'), qty, serial: v('serial') || 'N/A', subfamily: v('subfamily'),
      root: perm.rootcause ? v('root') : '', action: perm.rootcause ? v('action') : '', owner: isOp ? sess.name : (user.name || ''),
      client_id: uuid()
    };
    const btn = $('#df-submit'); btn.disabled = true;
    try { await QCOff.enqueue({ id: rec.client_id, ts: Date.now(), rec, error: '' }); }
    catch (err) { btn.disabled = false; toast('Gagal menyimpan di tablet: ' + (err.message || err), true); return; }
    btn.disabled = false;
    clearForm(); scanEl.value = '';
    const online = navigator.onLine !== false;
    say(online ? 'Tersimpan. Mengirim… scan harness berikutnya.' : 'Tersimpan di tablet (offline). Akan terkirim otomatis saat internet kembali. Scan harness berikutnya.', online ? 'df-ok' : 'df-warn');
    if (!online) toast('Offline — defect disimpan di tablet, terkirim otomatis saat online ✔');
    await refreshQueue();
    if (online) flush(false);
    scanEl.focus();
    autoCamera();
  });

  /* ---------- logout: ingatkan bila masih ada antrean ---------- */
  const lo = $('#btn-logout');
  if (lo) {
    const nl = lo.cloneNode(true); lo.replaceWith(nl);
    nl.addEventListener('click', () => {
      if (pendingN && !confirm('Masih ada ' + pendingN + ' defect belum terkirim. Logout tetap menyimpannya di tablet, tetapi baru terkirim setelah login ulang saat online. Lanjut logout?')) return;
      logout();
    });
  }

  /* ---------- mulai ---------- */
  const autoBox = $('#df-auto');
  if (autoBox) { autoBox.checked = autoOn(); autoBox.addEventListener('change', () => { lsSet(CAM_KEY, autoBox.checked ? '1' : '0'); if (autoBox.checked) autoCamera(); }); }
  const chg = $('#df-chg');
  if (chg) chg.addEventListener('click', async () => { const s = await askShift(false); if (s) { sess = s; paintOp(); if (!fs.disabled && shiftEl) { shiftEl.value = s.shift; } } });
  window.addEventListener('online', () => { paintNet(); flush(false); syncMasterIfStale(); showRecent(); });
  window.addEventListener('offline', () => { paintNet(); showRecent(); });
  async function syncMasterIfStale() { const m = await paintMaster(); if (!m || Date.now() - m.ts > MASTER_STALE_MS) syncMaster(false); }

  clearForm();
  paintNet();
  sess = isOp ? readShift() : null;
  paintOp();
  refreshQueue().then(() => { if (pendingN) flush(false); });
  syncMasterIfStale();
  showRecent();
  (async () => { if (await ensureShift()) { scanEl.focus(); autoCamera(); } })();
})();
