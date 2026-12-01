/* offline.js — penyimpanan di tablet untuk menu Input Defect (IndexedDB):
   * master  : salinan master Part Number (master_part + redtag) supaya scan tetap dikenali saat offline
   * queue   : antrean defect yang belum terkirim ke Supabase
   * meta    : waktu sinkron master
   Dipakai defect.js. Tidak bergantung pada Supabase. */
const QCOff = (function () {
  const DB = 'qc-defect', VER = 1;
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('master', { keyPath: 'k' });
      d.createObjectStore('queue', { keyPath: 'id' });
      d.createObjectStore('meta', { keyPath: 'k' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  // jalankan fn(store) di satu transaksi; hasilnya = nilai yang dikembalikan fn (boleh IDBRequest)
  async function tx(store, mode, fn) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      let out;
      try { out = fn(t.objectStore(store)); } catch (e) { rej(e); return; }
      t.oncomplete = () => res(out && typeof out === 'object' && 'result' in out ? out.result : out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  const get = (s, k) => tx(s, 'readonly', st => st.get(k));
  const all = s => tx(s, 'readonly', st => st.getAll());
  const put = (s, v) => tx(s, 'readwrite', st => st.put(v));
  const del = (s, k) => tx(s, 'readwrite', st => st.delete(k));
  const norm = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  const key = v => norm(v).toLowerCase();
  const stripNo = v => norm(v).replace(/^\d+\s*[.)\-:]\s*/, '');

  /* ---------- master Part Number ---------- */
  async function pageAll(table, cols, order) {
    const out = [], size = 1000;
    for (let from = 0; ; from += size) {
      let q = sb.from(table).select(cols);
      if (order) q = q.order(order, { ascending: false });
      const { data, error } = await q.range(from, from + size - 1);
      if (error) return { rows: out, error };
      out.push(...data);
      if (data.length < size) break;
    }
    return { rows: out, error: null };
  }
  // Unduh master (master_part dulu, lalu pn dari tabel redtag yang belum ada di master). Cache lama dipertahankan bila gagal.
  async function syncMaster() {
    if (!sb) return { ok: false, msg: 'Supabase belum siap' };
    const m = new Map();
    const a = await pageAll('master_part', 'pn_key,pn,model,family,description', 'id');
    a.rows.forEach(r => m.set(r.pn_key, { k: r.pn_key, pn: r.pn, harness: r.description || '', model: r.model || '', family: r.family || '' }));
    const b = await pageAll('redtag', 'pn,harness,project,family', 'id');
    if (a.error && b.error) return { ok: false, msg: a.error.message };
    b.rows.forEach(r => {
      const k = key(r.pn);
      if (!k) return;
      const cur = m.get(k);
      if (!cur) m.set(k, { k, pn: r.pn, harness: r.harness || '', model: r.project || '', family: stripNo(r.family) });
      else { if (!cur.harness) cur.harness = r.harness || ''; if (!cur.model) cur.model = r.project || ''; if (!cur.family) cur.family = stripNo(r.family); }
    });
    if (!m.size) return { ok: false, msg: 'Master kosong / tidak bisa dibaca' };
    const d = await open();
    await new Promise((res, rej) => {
      const t = d.transaction(['master', 'meta'], 'readwrite');
      const s = t.objectStore('master');
      s.clear();
      m.forEach(v => s.put(v));
      t.objectStore('meta').put({ k: 'master', ts: Date.now(), n: m.size });
      t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
    return { ok: true, n: m.size };
  }
  const masterMeta = () => get('meta', 'master');
  async function localLookup(cands) {
    for (const c of cands) { const r = await get('master', key(c)); if (r) return { pn: r.pn, harness: r.harness, model: r.model, family: r.family }; }
    return null;
  }

  /* ---------- antrean defect ---------- */
  const enqueue = item => put('queue', item);
  const queueList = async () => (await all('queue')).sort((a, b) => a.ts - b.ts);
  const queueSave = item => put('queue', item);
  const queueRemove = id => del('queue', id);

  return { syncMaster, masterMeta, localLookup, enqueue, queueList, queueSave, queueRemove };
})();
