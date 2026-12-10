/* Toolshed core: registry, router, UI helpers. Stores nothing: no localStorage, cookies or IndexedDB. */
(function () {
  'use strict';
  const T = window.T = { tools: [], byId: {}, fav: new Set(), recent: [], pending: null };
  T.inClaude = /(^|\.)claude(usercontent)?\.(ai|com)$/i.test(location.hostname) || /claude/i.test(location.hostname) || !!window.claude || (function () { try { return window.top !== window; } catch (e) { return true; } })();

  // Privacy guard for the standalone app: forbid sending anything to any other server.
  if (!T.inClaude) {
    const m = document.createElement('meta');
    m.httpEquiv = 'Content-Security-Policy';
    m.content = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self' data: blob:; frame-src 'self' blob:; object-src 'none'; form-action 'none'; base-uri 'self'";
    document.head.prepend(m);
  }

  T.cats = [
    { id: 'images', name: 'Images', c: '#7fb2ff', d: 'Compress, resize, convert, crop, edit and clean up photos.' },
    { id: 'pdf', name: 'PDF', c: '#ff9a8b', d: 'Merge, split, rotate, number, watermark and convert PDFs.' },
    { id: 'office', name: 'Office', c: '#e8a1ff', d: 'Word, PowerPoint and Excel: merge, split, reorder slides, convert and clean.' },
    { id: 'data', name: 'Data', c: '#7fdca0', d: 'Format and convert JSON, CSV, YAML, XML and SQL.' },
    { id: 'dev', name: 'Developer', c: '#b59bff', d: 'Encoders, decoders, generators, testers and references.' },
    { id: 'text', name: 'Text', c: '#ffd166', d: 'Count, clean, convert, sort and extract text.' },
    { id: 'design', name: 'Design', c: '#ff8fc7', d: 'Colours, gradients, shadows, contrast and CSS helpers.' },
    { id: 'files', name: 'Files', c: '#6fd6c2', d: 'ZIP, hashes, hex, file inspection and encryption.' },
    { id: 'security', name: 'Security', c: '#5fd3f3', d: 'Passwords, encryption, 2FA codes, keys and checksums.' },
    { id: 'media', name: 'Media', c: '#c99bff', d: 'Audio tones, recording, trimming and video frames.' },
    { id: 'util', name: 'Utilities', c: '#ffb36b', d: 'QR codes, converters, calculators, clocks and timers.' },
    { id: 'business', name: 'Business', c: '#e3c78a', d: 'Invoices, receipts, quotes and money calculators.' },
    { id: 'social', name: 'Social', c: '#ff8f87', d: 'Post images, thumbnails, threads and character limits.' },
    { id: 'life', name: 'Everyday', c: '#9ad86b', d: 'Extras for daily life: planning, health, money and decisions.' }
  ];
  T.catById = Object.fromEntries(T.cats.map(c => [c.id, c]));

  T.add = function (cat, list) {
    for (const t of list) {
      t.cat = cat;
      if (T.byId[t.id]) console.warn('duplicate tool id', t.id);
      T.byId[t.id] = t; T.tools.push(t);
    }
  };

  /* ---------- helpers ---------- */
  const h = T.h = {};
  const esc = h.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  h.$ = (sel, root) => (root || document).querySelector(sel);
  h.$$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  h.div = (html, cls) => { const d = document.createElement('div'); if (cls) d.className = cls; d.innerHTML = html || ''; return d; };
  h.panel = (root, html) => { const p = h.div(html, 'panel'); root.appendChild(p); return p; };
  h.bytes = n => { if (!isFinite(n)) return '-'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return (i ? n.toFixed(n < 10 ? 2 : 1) : n) + ' ' + u[i]; };
  h.num = (n, d = 2) => isFinite(n) ? Number(n).toLocaleString(undefined, { maximumFractionDigits: d }) : '-';
  h.money = (n, cur = 'USD') => { try { return Number(n).toLocaleString(undefined, { style: 'currency', currency: cur }); } catch (e) { return h.num(n); } };
  h.debounce = (fn, ms = 150) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  h.base = name => name.replace(/\.[^.]+$/, '');
  h.ext = name => (name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();

  let toastT;
  h.toast = msg => {
    let t = h.$('.toast'); if (!t) { t = h.div('', 'toast'); t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2600);
  };
  h.copy = async text => {
    try { await navigator.clipboard.writeText(text); h.toast('Copied'); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); h.toast('Copied'); } catch (e2) { h.toast('Copy blocked: select the text and copy it'); }
      ta.remove();
    }
  };

  const LIBS = { pdflib: 'vendor/pdf-lib.min.js', pdfjs: 'vendor/pdf.min.js', jszip: 'vendor/jszip.min.js', qr: 'vendor/qrcode.js', barcode: 'vendor/JsBarcode.all.min.js', yaml: 'vendor/js-yaml.min.js', marked: 'vendor/marked.min.js', excel: 'vendor/exceljs.min.js' };
  const libCache = {};
  h.lib = name => libCache[name] || (libCache[name] = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = LIBS[name];
    s.onload = () => {
      if (name === 'pdfjs' && window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', document.baseURI).href;
      res();
    };
    s.onerror = () => { delete libCache[name]; rej(new Error('Could not load the ' + name + ' library')); };
    document.head.appendChild(s);
  }));

  /* downloads: inside Claude use the downloads capability, else a normal browser download */
  const OK_EXT = new Set('gif png jpg jpeg webp mp4 webm txt json md docx pptx epub csv ttf html svg pdf xlsx zip ics mp3 m4a tif tiff otf woff2'.split(' '));
  let dlP = null;
  const getDl = () => {
    if (!dlP) dlP = (window.claude && window.claude.use) ? Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 8000))]).catch(() => null) : Promise.resolve(null);
    return dlP;
  };
  h.save = async (data, filename) => {
    let blob = data instanceof Blob ? data : new Blob([data]);
    if (T.inClaude) {
      const dl = await getDl();
      if (dl) {
        let name = filename;
        if (!OK_EXT.has(h.ext(filename))) {
          await h.lib('jszip'); const z = new JSZip(); z.file(filename, blob);
          blob = await z.generateAsync({ type: 'blob' }); name = filename + '.zip';
        }
        try { await dl.save({ filename: name, data: blob }); h.toast('Saved ' + name); }
        catch (e) { if (e && e.code === 'declined') return; h.toast('Could not save here (' + ((e && (e.message || e.code)) || 'unavailable') + '). Try the installed app.'); }
        return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    h.toast('Saved ' + filename);
  };
  h.saveZip = async (entries, filename) => { // entries: [{name, data}]
    await h.lib('jszip'); const z = new JSZip();
    const seen = {};
    for (const e of entries) { let n = e.name; if (seen[n]) { n = h.base(n) + '-' + (++seen[n]) + (h.ext(n) ? '.' + h.ext(n) : ''); } else seen[n] = 1; z.file(n, e.data); }
    h.save(await z.generateAsync({ type: 'blob' }), filename);
  };

  /* images */
  h.img = src => new Promise((res, rej) => {
    const url = src instanceof Blob ? URL.createObjectURL(src) : src;
    const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That image could not be read')); i.src = url;
  });
  h.canvas = (w, hgt) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hgt)); return c; };
  h.toBlob = (c, type = 'image/png', q = 0.92) => new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Could not encode image')), type, q));
  h.fileText = f => f.text ? f.text() : new Response(f).text();
  h.fileBuf = f => f.arrayBuffer ? f.arrayBuffer() : new Response(f).arrayBuffer();

  /* form builder: fields [{id,label,type,value,options,min,max,step,ph,full}] */
  h.fieldHTML = f => {
    const id = 'f-' + f.id, v = f.value ?? '';
    const lab = `<span>${esc(f.label)}</span>`;
    if (f.type === 'select') return `<label class="f"${f.full ? ' style="flex-basis:100%"' : ''}>${lab}<select id="${id}">${f.options.map(o => { const [val, txt] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}"${String(val) === String(v) ? ' selected' : ''}>${esc(txt)}</option>`; }).join('')}</select></label>`;
    if (f.type === 'checkbox') return `<label class="f ck"><input type="checkbox" id="${id}"${v ? ' checked' : ''}><span>${esc(f.label)}</span></label>`;
    if (f.type === 'textarea') return `<label class="f" style="flex-basis:100%">${lab}<textarea id="${id}"${f.ph ? ` placeholder="${esc(f.ph)}"` : ''}${f.rows ? ` style="min-height:${f.rows * 24}px"` : ''}${f.prose ? ' class="prose"' : ''}>${esc(v)}</textarea></label>`;
    if (f.type === 'range') return `<label class="f">${lab.replace('</span>', ` <b id="${id}-v">${esc(v)}</b></span>`)}<input type="range" id="${id}" value="${esc(v)}" min="${f.min ?? 0}" max="${f.max ?? 100}" step="${f.step ?? 1}"></label>`;
    return `<label class="f"${f.full ? ' style="flex-basis:100%"' : ''}>${lab}<input type="${f.type || 'text'}" id="${id}" value="${esc(v)}"${f.min != null ? ` min="${f.min}"` : ''}${f.max != null ? ` max="${f.max}"` : ''}${f.step != null ? ` step="${f.step}"` : ''}${f.ph ? ` placeholder="${esc(f.ph)}"` : ''}${f.type === 'number' ? ' inputmode="decimal"' : ''} autocomplete="off" spellcheck="false"></label>`;
  };
  h.readFields = (root, fields) => {
    const v = {};
    for (const f of fields) {
      const e = h.$('#f-' + f.id, root); if (!e) continue;
      v[f.id] = f.type === 'checkbox' ? e.checked : f.type === 'number' || f.type === 'range' ? parseFloat(e.value) : e.value;
      if (f.type === 'range') { const b = h.$('#f-' + f.id + '-v', root); if (b) b.textContent = e.value; }
    }
    return v;
  };
  // h.form(root, fields, compute(v, out), {cols, button}) -> {panel, out, values, run}
  h.form = (root, fields, compute, opt = {}) => {
    const p = h.panel(root, `<div class="row">${fields.map(h.fieldHTML).join('')}</div>${opt.button ? `<div class="row" style="margin-top:12px"><button class="btn pri" data-go>${esc(opt.button)}</button></div>` : ''}<div class="res" style="margin-top:14px"></div>`);
    const out = h.$('.res', p);
    const run = async () => { try { await compute(h.readFields(p, fields), out, p); } catch (e) { out.innerHTML = `<p class="err">${esc(e.message || e)}</p>`; } };
    if (opt.button) { h.$('[data-go]', p).onclick = run; p.addEventListener('input', () => h.readFields(p, fields)); }
    else { const d = h.debounce(run, 80); p.addEventListener('input', d); p.addEventListener('change', d); }
    if (!opt.button || opt.autorun) run();
    return { panel: p, out, run, values: () => h.readFields(p, fields) };
  };
  h.stats = list => `<div class="stats">${list.map(([k, v]) => `<div class="stat"><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join('')}</div>`;
  h.bigResult = (label, value, sub) => `<div class="muted">${esc(label)}</div><div class="big">${esc(value)}</div>${sub ? `<div class="muted" style="margin-top:6px">${esc(sub)}</div>` : ''}`;

  // text in -> text out: h.textIO(root, {sample, fn(text, v) => string | {out, info}, fields, ext, outName, button, inLabel, outLabel})
  h.textIO = (root, o) => {
    const fields = o.fields || [];
    const p = h.panel(root, `
      <div class="cols">
        <label class="f"><span>${esc(o.inLabel || 'Input')}</span><textarea id="tin" spellcheck="false"${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}${o.prose ? ' class="prose"' : ''}>${esc(o.sample || '')}</textarea></label>
        <label class="f"><span>${esc(o.outLabel || 'Result')}</span><textarea id="tout" readonly spellcheck="false"${o.prose ? ' class="prose"' : ''}></textarea></label>
      </div>
      ${fields.length ? `<div class="row" style="margin-top:12px">${fields.map(h.fieldHTML).join('')}</div>` : ''}
      <div class="row" style="margin-top:12px">${o.button ? `<button class="btn pri" data-go>${esc(o.button)}</button>` : ''}<button class="btn" data-copy>Copy result</button><button class="btn" data-save>Save as file</button><button class="btn" data-swap title="Use result as input">Use result as input</button><button class="btn" data-clear>Clear</button><span class="muted" data-info></span></div>`);
    const tin = h.$('#tin', p), tout = h.$('#tout', p), info = h.$('[data-info]', p);
    const run = async () => {
      info.textContent = ''; info.className = 'muted';
      try {
        const r = await o.fn(tin.value, h.readFields(p, fields));
        if (r && typeof r === 'object') { tout.value = r.out ?? ''; if (r.info) info.textContent = r.info; }
        else tout.value = r ?? '';
      } catch (e) { tout.value = ''; info.textContent = e.message || String(e); info.className = 'err'; }
    };
    if (o.button) h.$('[data-go]', p).onclick = run;
    else { const d = h.debounce(run, 120); tin.addEventListener('input', d); p.addEventListener('change', d); p.addEventListener('input', e => { if (e.target !== tin) d(); }); }
    h.$('[data-copy]', p).onclick = () => h.copy(tout.value);
    h.$('[data-save]', p).onclick = () => h.save(tout.value, (o.outName || 'result') + '.' + (typeof o.ext === 'function' ? o.ext(h.readFields(p, fields)) : (o.ext || 'txt')));
    h.$('[data-swap]', p).onclick = () => { tin.value = tout.value; run(); };
    h.$('[data-clear]', p).onclick = () => { tin.value = ''; tout.value = ''; info.textContent = ''; tin.focus(); };
    if (o.fileLoad) {
      const dz = h.drop(p, { accept: o.fileLoad, label: 'Or open a file', small: true, onFiles: async fs => { tin.value = await h.fileText(fs[0]); run(); } });
      p.insertBefore(dz, p.firstChild);
    }
    run();
    return { panel: p, tin, tout, run };
  };

  // drop zone: returns element; consumes T.pending files if they match
  h.drop = (root, o) => {
    const dz = h.div(`<input type="file"${o.accept ? ` accept="${esc(o.accept)}"` : ''}${o.multiple ? ' multiple' : ''}><b>${esc(o.label || (o.multiple ? 'Choose files or drop them here' : 'Choose a file or drop it here'))}</b><small>${esc(o.hint || 'Stays on this device. Nothing is uploaded.')}</small>`, 'dropzone');
    if (o.small) { dz.style.minHeight = '0'; dz.style.padding = '12px'; dz.style.marginBottom = '12px'; }
    dz.tabIndex = 0; dz.setAttribute('role', 'button');
    const inp = h.$('input', dz);
    const take = fs => { fs = [...fs]; if (!fs.length) return; if (!o.multiple) fs = fs.slice(0, 1); o.onFiles(fs); };
    dz.onclick = e => { if (e.target !== inp) inp.click(); };
    dz.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } };
    inp.onchange = () => { take(inp.files); inp.value = ''; };
    dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
    dz.ondragleave = () => dz.classList.remove('over');
    dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); take(e.dataTransfer.files); };
    if (root && !o.small) root.appendChild(dz);
    if (T.pending && T.pending.length) { const fs = T.pending; T.pending = null; setTimeout(() => take(fs), 0); }
    return dz;
  };
  // paste images/files anywhere in a tool view
  document.addEventListener('paste', e => {
    const dz = h.$('#view .dropzone'); if (!dz) return;
    const files = [...(e.clipboardData?.files || [])]; if (!files.length) return;
    const inp = h.$('input', dz); const dt = new DataTransfer(); files.forEach(f => dt.items.add(f));
    inp.files = dt.files; inp.dispatchEvent(new Event('change'));
  });

  h.fileList = (root) => { const d = h.div('', 'files'); root.appendChild(d); return d; };
  h.btn = (label, onclick, pri) => { const b = document.createElement('button'); b.className = 'btn' + (pri ? ' pri' : ''); b.textContent = label; b.onclick = onclick; return b; };
  h.busy = async (btn, fn) => { const t = btn.textContent; btn.disabled = true; btn.textContent = 'Working…'; try { return await fn(); } catch (e) { h.toast(e.message || String(e)); console.error(e); } finally { btn.disabled = false; btn.textContent = t; } };
  h.table = (rows, head) => `<div class="scroll" style="max-height:480px"><table>${head ? `<thead><tr>${head.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>` : ''}<tbody>${rows.map(r => `<tr>${r.map(c => `<td${typeof c === 'number' ? ' class="n"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  h.rand = n => { const a = new Uint32Array(1); const lim = 2 ** 32 - (2 ** 32 % n); let x; do { crypto.getRandomValues(a); x = a[0]; } while (x >= lim); return x % n; };
  h.hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  h.copyBtn = getText => h.btn('Copy', () => h.copy(typeof getText === 'function' ? getText() : getText));

  /* ---------- views ---------- */
  const view = () => h.$('#view');
  const icon = t => (t.ab || t.name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('')).toUpperCase().slice(0, 2);
  const card = t => { const c = T.catById[t.cat]; return `<a class="card" href="#${t.id}" style="--c:${c.c}"><span class="ic">${esc(icon(t))}</span><span><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></span></a>`; };
  const grid = list => list.length ? `<div class="grid">${list.map(card).join('')}</div>` : '<div class="empty">No tools match. Try another word.</div>';

  function renderNav(active) {
    const counts = {}; T.tools.forEach(t => counts[t.cat] = (counts[t.cat] || 0) + 1);
    const items = [['home', 'Home', 'var(--ink3)', T.tools.length], ['favorites', 'Starred', '#ffd166', T.fav.size], ...T.cats.map(c => ['c-' + c.id, c.name, c.c, counts[c.id] || 0])];
    h.$('#nav').innerHTML = items.map(([id, n, c, k]) => `<a href="#${id}" class="${active === id ? 'on' : ''}"><span class="dot" style="--c:${c}"></span><span>${esc(n)}</span><span>${k}</span></a>`).join('');
    h.$('#chips').innerHTML = items.map(([id, n, c]) => `<a href="#${id}" class="${active === id ? 'on' : ''}"><span class="dot" style="--c:${c}"></span>${esc(n)}</a>`).join('');
    const on = h.$('#chips a.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  const KINDS = [
    ['image', f => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|svg|avif|heic|ico)$/i.test(f.name)],
    ['pdf', f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)],
    ['csv', f => /csv/.test(f.type) || /\.(csv|tsv)$/i.test(f.name)],
    ['json', f => /json/.test(f.type) || /\.json$/i.test(f.name)],
    ['docx', f => /wordprocessingml/.test(f.type) || /\.(docx|docm|dotx)$/i.test(f.name)],
    ['pptx', f => /presentationml/.test(f.type) || /\.(pptx|pptm|potx|ppsx)$/i.test(f.name)],
    ['xlsx', f => /spreadsheetml/.test(f.type) || /\.(xlsx|xlsm|xltx)$/i.test(f.name)],
    ['zip', f => /zip/.test(f.type) || /\.zip$/i.test(f.name)],
    ['audio', f => /^audio\//.test(f.type) || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(f.name)],
    ['video', f => /^video\//.test(f.type) || /\.(mp4|webm|mov|mkv)$/i.test(f.name)],
    ['text', f => /^text\//.test(f.type) || /\.(txt|md|xml|yaml|yml|html|css|js|ts|sql|log)$/i.test(f.name)]
  ];
  function home() {
    renderNav('home');
    const quick = ['image-compress', 'image-resize', 'pdf-merge', 'qr-code', 'password-generator', 'json-formatter', 'unit-converter', 'word-counter', 'image-convert', 'pdf-split', 'word-merge', 'pptx-merge', 'excel-merge'].filter(id => T.byId[id]);
    const fav = [...T.fav].map(id => T.byId[id]).filter(Boolean);
    const rec = T.recent.map(id => T.byId[id]).filter(Boolean);
    view().innerHTML = `
      <h1>Toolshed</h1>
      <p class="lede">${T.tools.length} tools that run right here on your device. Search above, drop in a file to see what can open it, or browse a category.</p>
      <div class="hero"><div id="smart"></div><div class="quick"><h3>Quick picks</h3>${quick.map(id => `<a href="#${id}">${esc(T.byId[id].name)}</a>`).join('')}</div></div>
      ${fav.length ? `<h2>Starred this session</h2>${grid(fav)}` : ''}
      ${rec.length ? `<h2>Opened this session</h2>${grid(rec.slice(0, 6))}` : ''}
      ${T.cats.map(c => { const list = T.tools.filter(t => t.cat === c.id); return `<h2 id="h-${c.id}"><a href="#c-${c.id}" style="color:var(--ink);text-decoration:none"><span class="dot" style="--c:${c.c};display:inline-block;margin-right:8px"></span>${esc(c.name)}</a> <span class="muted" style="font-weight:400">${list.length}</span></h2>${grid(list)}`; }).join('')}
      <p class="muted" style="margin-top:32px">Starred and recent tools are kept in memory only and vanish when you close the app.</p>`;
    const smart = h.$('#smart');
    const dz = h.drop(smart, { multiple: true, label: 'Drop any file to find tools for it', hint: 'Images, PDFs, CSV, JSON, ZIP, audio, video, text. Nothing leaves this device.', onFiles: fs => {
      const f = fs[0]; const kind = (KINDS.find(([, test]) => test(f)) || ['any'])[0];
      const list = T.tools.filter(t => t.accepts && (t.accepts.includes(kind) || t.accepts.includes('any')));
      let s = h.$('.suggest', smart); if (!s) { s = h.div('', 'suggest'); smart.appendChild(s); }
      s.innerHTML = `<span class="muted" style="width:100%">${esc(f.name)} (${h.bytes(f.size)}): pick a tool</span>` + list.map(t => `<a class="btn" href="#${t.id}" data-id="${t.id}">${esc(t.name)}</a>`).join('');
      h.$$('a', s).forEach(a => a.onclick = () => { T.pending = fs; });
    } });
    dz.style.flex = '1';
  }
  function category(id) {
    const c = T.catById[id]; if (!c) return home();
    renderNav('c-' + id);
    const list = T.tools.filter(t => t.cat === id);
    view().innerHTML = `<h1>${esc(c.name)}</h1><p class="lede">${esc(c.d)} ${list.length} tools.</p>${grid(list)}`;
  }
  function favorites() {
    renderNav('favorites');
    const list = [...T.fav].map(i => T.byId[i]).filter(Boolean);
    view().innerHTML = `<h1>Starred</h1><p class="lede">Tap the star on any tool to pin it here. Stars last until you close the app, then they're forgotten.</p>${list.length ? grid(list) : '<div class="empty">Nothing starred yet.</div>'}`;
  }
  function search(q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const scored = T.tools.map(t => {
      const n = t.name.toLowerCase(), hay = (t.name + ' ' + t.desc + ' ' + (t.kw || '') + ' ' + T.catById[t.cat].name).toLowerCase();
      let s = 0; for (const w of words) { if (!hay.includes(w)) return null; s += n.startsWith(w) ? 5 : n.includes(w) ? 3 : 1; }
      return [s, t];
    }).filter(Boolean).sort((a, b) => b[0] - a[0]).map(x => x[1]);
    renderNav('');
    view().innerHTML = `<h1>Results for “${esc(q)}”</h1><p class="lede">${scored.length} tool${scored.length === 1 ? '' : 's'}. Press Enter to open the first.</p>${grid(scored)}`;
    return scored;
  }
  let cleanup = [];
  T.onLeave = fn => cleanup.push(fn);
  function tool(t) {
    renderNav('c-' + t.cat);
    T.recent = [t.id, ...T.recent.filter(i => i !== t.id)].slice(0, 12);
    const c = T.catById[t.cat];
    view().innerHTML = `<div class="thead"><a class="back" href="#c-${t.cat}" aria-label="Back to ${esc(c.name)}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M15 18l-6-6 6-6"/></svg></a><div><span class="tag"><span class="dot" style="--c:${c.c}"></span>${esc(c.name)}</span><h1 style="margin:0">${esc(t.name)}</h1></div><button class="star${T.fav.has(t.id) ? ' on' : ''}" aria-label="Star this tool" aria-pressed="${T.fav.has(t.id)}"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 17.3l-5.9 3.2 1.3-6.5L2.5 9.4l6.6-.8z"/></svg></button></div><p class="lede" style="margin-top:8px">${esc(t.desc)}</p><div class="tool" id="toolroot"></div>`;
    const star = h.$('.star', view());
    star.onclick = () => { T.fav.has(t.id) ? T.fav.delete(t.id) : T.fav.add(t.id); star.classList.toggle('on'); star.setAttribute('aria-pressed', T.fav.has(t.id)); renderNav('c-' + t.cat); };
    const root = h.$('#toolroot');
    try { const r = t.run(root, h); if (r && r.catch) r.catch(e => { root.innerHTML += `<p class="err">${esc(e.message || e)}</p>`; console.error(e); }); }
    catch (e) { root.innerHTML = `<p class="err">This tool hit an error: ${esc(e.message || e)}</p>`; console.error(e); }
  }

  let lastResults = [];
  function route() {
    cleanup.forEach(f => { try { f(); } catch (e) { } }); cleanup = [];
    const id = decodeURIComponent(location.hash.slice(1));
    if (T.byId[id]) tool(T.byId[id]);
    else if (id.startsWith('c-')) category(id.slice(2));
    else if (id === 'favorites') favorites();
    else home();
    if (!T._typing) window.scrollTo(0, 0);
  }
  T.go = id => { if (location.hash === '#' + id) route(); else location.hash = id; };

  T.start = function () {
    window.addEventListener('hashchange', route);
    const q = h.$('#q');
    q.addEventListener('input', () => {
      const v = q.value.trim();
      T._typing = true;
      if (v) { if (location.hash) history.replaceState(null, '', location.pathname + location.search); cleanup.forEach(f => { try { f(); } catch (e) { } }); cleanup = []; lastResults = search(v); }
      else route();
      T._typing = false;
    });
    q.addEventListener('keydown', e => { if (e.key === 'Enter' && lastResults[0] && q.value.trim()) { const id = lastResults[0].id; q.value = ''; q.blur(); T.go(id); } if (e.key === 'Escape') { q.value = ''; q.blur(); route(); } });
    window.addEventListener('hashchange', () => { if (q.value) q.value = ''; });
    document.addEventListener('keydown', e => {
      if ((e.key === '/' || (e.key === 'k' && (e.metaKey || e.ctrlKey))) && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); q.focus(); q.select(); }
    });
    route();

    // install: standalone PWA prompt, or Claude desktop install
    const ib = h.$('#installBtn');
    if (!T.inClaude) {
      let deferred;
      window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; ib.style.display = 'flex'; });
      ib.onclick = async () => { if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; ib.style.display = 'none'; } };
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        navigator.serviceWorker.register('sw.js').catch(() => { });
      }
    } else if (window.claude && window.claude.use) {
      window.claude.use('desktop').then(async d => {
        if (!d || !d.install) return;
        const st = await d.install.state();
        if (st === 'available') { ib.style.display = 'flex'; ib.textContent = 'Install as desktop app'; ib.onclick = () => d.install.request(); }
      }).catch(() => { });
      getDl();
    }
  };
})();
