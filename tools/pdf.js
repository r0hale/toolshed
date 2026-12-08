(function () {
  const h = T.h, esc = h.esc;
  const lib = () => h.lib('pdflib');
  const load = async f => { await lib(); return PDFLib.PDFDocument.load(await h.fileBuf(f), { ignoreEncryption: true }); };
  const pdfjsDoc = async f => { await h.lib('pdfjs'); return pdfjsLib.getDocument({ data: new Uint8Array(await h.fileBuf(f)), isEvalSupported: false }).promise; };
  const render = async (doc, n, scale = 0.3) => { const pg = await doc.getPage(n); const vp = pg.getViewport({ scale }); const c = h.canvas(vp.width, vp.height); await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; return c; };
  const savePdf = async (doc, name) => h.save(new Blob([await doc.save({ useObjectStreams: true })], { type: 'application/pdf' }), name);
  const ranges = (s, n) => { // "1-3, 5, 8-" -> zero-based indexes
    const out = []; for (const part of String(s).split(',').map(x => x.trim()).filter(Boolean)) {
      const m = part.match(/^(\d*)\s*-\s*(\d*)$/); if (m) { const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : n; for (let i = a; i <= b; i++) if (i >= 1 && i <= n) out.push(i - 1); }
      else if (/^\d+$/.test(part)) { const i = +part; if (i >= 1 && i <= n) out.push(i - 1); } else throw new Error('Could not read the page list "' + part + '". Use forms like 1-3, 5, 8-');
    } return out;
  };
  const rgb = hex => PDFLib.rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
  const kind = fd => fd instanceof PDFLib.PDFCheckBox ? 'check' : fd instanceof PDFLib.PDFTextField ? 'text' : (fd instanceof PDFLib.PDFDropdown || fd instanceof PDFLib.PDFOptionList || fd instanceof PDFLib.PDFRadioGroup) ? 'choice' : '';
  const SIZES = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008], a5: [419.53, 595.28], a3: [841.89, 1190.55] };

  // generic: one PDF in, options, button, out
  function onePdf(root, o) {
    let file = null, doc = null;
    const fields = o.fields || [];
    const p = h.panel(root, `<div class="muted" data-info>Add a PDF to begin.</div><div class="row" style="margin-top:12px">${fields.map(h.fieldHTML).join('')}<button class="btn pri" data-go disabled>${esc(o.button || 'Save PDF')}</button></div><div data-extra style="margin-top:12px"></div>`);
    root.insertBefore(h.drop(null, { accept: 'application/pdf,.pdf', onFiles: async ([f]) => {
      file = f; try { doc = await load(f); h.$('[data-info]', p).innerHTML = `<b>${esc(f.name)}</b> · ${doc.getPageCount()} pages · ${h.bytes(f.size)}`; h.$('[data-go]', p).disabled = false; if (o.onLoad) await o.onLoad(doc, f, p); }
      catch (e) { h.$('[data-info]', p).innerHTML = `<span class="err">Could not open this PDF: ${esc(e.message)}</span>`; }
    } }), p);
    h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { doc = await load(file); await o.go(doc, h.readFields(p, fields), file, p); });
    return p;
  }

  T.add('pdf', [
    { id: 'pdf-merge', name: 'Merge PDFs', desc: 'Combine several PDFs into one, in the order you choose.', kw: 'join combine append', accepts: ['pdf'],
      run: root => {
        let files = [];
        const p = h.panel(root, `<div class="files"><div class="muted">Add two or more PDFs.</div></div><div class="row" style="margin-top:12px"><button class="btn pri" data-go disabled>Merge and save</button><span class="muted" data-i></span></div>`);
        const list = () => { const L = h.$('.files', p); L.innerHTML = ''; files.forEach((f, i) => { const r = h.div(`<span>${i + 1}. ${esc(f.name)}</span><span class="muted">${h.bytes(f.size)}</span>`, 'file'); r.appendChild(h.btn('↑', () => { if (i) { [files[i - 1], files[i]] = [files[i], files[i - 1]]; list(); } })); r.appendChild(h.btn('↓', () => { if (i < files.length - 1) { [files[i + 1], files[i]] = [files[i], files[i + 1]]; list(); } })); r.appendChild(h.btn('Remove', () => { files.splice(i, 1); list(); })); L.appendChild(r); }); h.$('[data-go]', p).disabled = files.length < 2; };
        root.insertBefore(h.drop(null, { accept: 'application/pdf,.pdf', multiple: true, label: 'Choose PDFs or drop them here (add more any time)', onFiles: fs => { files.push(...fs); list(); } }), p);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { await lib(); const out = await PDFLib.PDFDocument.create(); for (const f of files) { const d = await load(f); (await out.copyPages(d, d.getPageIndices())).forEach(pg => out.addPage(pg)); } h.$('[data-i]', p).textContent = out.getPageCount() + ' pages'; await savePdf(out, 'merged.pdf'); });
      } },
    { id: 'pdf-split', name: 'Split PDF', desc: 'Extract page ranges into a new PDF, or split every page into its own file.', kw: 'extract pages separate break', accepts: ['pdf'],
      run: root => onePdf(root, { button: 'Split and save', fields: [{ id: 'mode', label: 'Mode', type: 'select', value: 'range', options: [['range', 'Extract pages into one PDF'], ['each', 'Every page as its own PDF'], ['chunks', 'Split every N pages'], ['ranges', 'Each range as its own PDF']] }, { id: 'r', label: 'Pages (e.g. 1-3, 5, 8-)', value: '1-2' }, { id: 'n', label: 'N (for every N pages)', type: 'number', value: 2 }],
        go: async (doc, v, f) => {
          const n = doc.getPageCount(), base = h.base(f.name);
          const make = async idx => { const o = await PDFLib.PDFDocument.create(); (await o.copyPages(doc, idx)).forEach(pg => o.addPage(pg)); return o.save(); };
          if (v.mode === 'range') { const idx = ranges(v.r, n); if (!idx.length) throw new Error('No pages selected'); return h.save(new Blob([await make(idx)]), `${base}-pages.pdf`); }
          let groups = [];
          if (v.mode === 'each') groups = [...Array(n).keys()].map(i => [i]);
          else if (v.mode === 'chunks') { const k = Math.max(1, v.n | 0); for (let i = 0; i < n; i += k) groups.push([...Array(Math.min(k, n - i)).keys()].map(j => i + j)); }
          else groups = v.r.split(',').map(s => ranges(s, n)).filter(g => g.length);
          const files = []; for (const g of groups) files.push({ name: `${base}-${g[0] + 1}${g.length > 1 ? '-' + (g[g.length - 1] + 1) : ''}.pdf`, data: await make(g) });
          await h.saveZip(files, base + '-split.zip');
        } }) },
    { id: 'pdf-organize', name: 'Organize PDF Pages', desc: 'See every page, then reorder, rotate, delete or duplicate pages visually.', kw: 'reorder rearrange delete rotate pages thumbnails sort', accepts: ['pdf'],
      run: root => {
        let file = null, pages = [];
        const p = h.panel(root, `<div class="row" style="justify-content:space-between"><span class="muted" data-i>Add a PDF to see its pages.</span><button class="btn pri" data-go disabled>Save PDF</button></div><div class="thumbs" style="margin-top:12px;grid-template-columns:repeat(auto-fill,minmax(130px,1fr))"></div>`);
        const draw = () => {
          const g = h.$('.thumbs', p); g.innerHTML = '';
          pages.forEach((pg, i) => {
            const f = document.createElement('figure'); const c = h.canvas(pg.thumb.width, pg.thumb.height); c.getContext('2d').drawImage(pg.thumb, 0, 0); c.style.transform = `rotate(${pg.rot}deg)`; c.style.transition = 'transform .2s'; f.appendChild(c);
            f.insertAdjacentHTML('beforeend', `<div>Page ${pg.src + 1}</div><div class="row" style="gap:4px;justify-content:center;margin-top:4px"></div>`);
            const r = h.$('.row', f); const mk = (t, a, fn) => { const b = h.btn(t, fn); b.style.minHeight = '34px'; b.style.padding = '0 8px'; b.setAttribute('aria-label', a); r.appendChild(b); };
            mk('←', 'Move earlier', () => { if (i) { [pages[i - 1], pages[i]] = [pages[i], pages[i - 1]]; draw(); } });
            mk('⟳', 'Rotate', () => { pg.rot = (pg.rot + 90) % 360; draw(); });
            mk('⧉', 'Duplicate', () => { pages.splice(i + 1, 0, { ...pg }); draw(); });
            mk('✕', 'Delete', () => { pages.splice(i, 1); draw(); });
            mk('→', 'Move later', () => { if (i < pages.length - 1) { [pages[i + 1], pages[i]] = [pages[i], pages[i + 1]]; draw(); } });
            g.appendChild(f);
          });
          h.$('[data-i]', p).textContent = `${pages.length} pages`; h.$('[data-go]', p).disabled = !pages.length;
        };
        root.insertBefore(h.drop(null, { accept: 'application/pdf,.pdf', onFiles: async ([f]) => { file = f; h.$('[data-i]', p).textContent = 'Rendering pages…'; const d = await pdfjsDoc(f); pages = []; for (let i = 1; i <= d.numPages; i++) pages.push({ src: i - 1, rot: 0, thumb: await render(d, i, 0.25) }); draw(); } }), p);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { const src = await load(file); const out = await PDFLib.PDFDocument.create(); const copied = await out.copyPages(src, pages.map(x => x.src)); copied.forEach((pg, i) => { pg.setRotation(PDFLib.degrees((pg.getRotation().angle + pages[i].rot) % 360)); out.addPage(pg); }); await savePdf(out, h.base(file.name) + '-organized.pdf'); });
      } },
    { id: 'pdf-rotate', name: 'Rotate PDF', desc: 'Rotate all pages or just some pages by 90, 180 or 270 degrees.', kw: 'turn orientation landscape', accepts: ['pdf'],
      run: root => onePdf(root, { fields: [{ id: 'deg', label: 'Rotate', type: 'select', value: 90, options: [[90, '90° clockwise'], [180, '180°'], [270, '90° counter-clockwise']] }, { id: 'r', label: 'Pages (blank = all)', value: '' }],
        go: async (doc, v, f) => { const n = doc.getPageCount(); const idx = v.r.trim() ? ranges(v.r, n) : [...Array(n).keys()]; idx.forEach(i => { const pg = doc.getPage(i); pg.setRotation(PDFLib.degrees((pg.getRotation().angle + +v.deg) % 360)); }); await savePdf(doc, h.base(f.name) + '-rotated.pdf'); } }) },
    { id: 'pdf-delete-pages', name: 'Delete PDF Pages', desc: 'Remove the pages you list and keep the rest.', kw: 'remove pages', accepts: ['pdf'],
      run: root => onePdf(root, { fields: [{ id: 'r', label: 'Pages to delete (e.g. 2, 4-6)', value: '1' }],
        go: async (doc, v, f) => { const del = new Set(ranges(v.r, doc.getPageCount())); if (del.size >= doc.getPageCount()) throw new Error('That would delete every page'); [...del].sort((a, b) => b - a).forEach(i => doc.removePage(i)); await savePdf(doc, h.base(f.name) + '-trimmed.pdf'); } }) },
    { id: 'images-to-pdf', name: 'Images to PDF', desc: 'Turn photos or scans (JPG, PNG, WebP) into one PDF, one image per page.', kw: 'jpg to pdf png to pdf photos scan convert', accepts: ['image'],
      run: root => {
        let files = [];
        const fields = [{ id: 'size', label: 'Page size', type: 'select', value: 'fit', options: [['fit', 'Same as image'], ['a4', 'A4'], ['letter', 'US Letter'], ['legal', 'Legal'], ['a5', 'A5']] }, { id: 'orient', label: 'Orientation', type: 'select', value: 'auto', options: [['auto', 'Auto'], ['p', 'Portrait'], ['l', 'Landscape']] }, { id: 'm', label: 'Margin (pt)', type: 'number', value: 24 }, { id: 'q', label: 'JPG quality', type: 'range', value: 85, min: 30, max: 100 }];
        const p = h.panel(root, `<div class="row">${fields.map(h.fieldHTML).join('')}</div><div class="files" style="margin-top:12px"></div><div class="row" style="margin-top:12px"><button class="btn pri" data-go disabled>Create PDF</button></div>`);
        const list = () => { const L = h.$('.files', p); L.innerHTML = ''; files.forEach((f, i) => { const r = h.div(`<span>${i + 1}. ${esc(f.name)}</span>`, 'file'); r.appendChild(h.btn('↑', () => { if (i) { [files[i - 1], files[i]] = [files[i], files[i - 1]]; list(); } })); r.appendChild(h.btn('Remove', () => { files.splice(i, 1); list(); })); L.appendChild(r); }); h.$('[data-go]', p).disabled = !files.length; };
        root.insertBefore(h.drop(null, { accept: 'image/*', multiple: true, label: 'Choose images (add more any time)', onFiles: fs => { files.push(...fs); list(); } }), p);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => {
          await lib(); const v = h.readFields(p, fields); const doc = await PDFLib.PDFDocument.create();
          for (const f of files) {
            const img = await h.img(f); const c = h.canvas(img.naturalWidth, img.naturalHeight), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0);
            const isPng = f.type === 'image/png'; const bytes = new Uint8Array(await (await h.toBlob(c, isPng ? 'image/png' : 'image/jpeg', v.q / 100)).arrayBuffer());
            const em = isPng ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
            let W, H; const land = v.orient === 'l' || (v.orient === 'auto' && img.naturalWidth > img.naturalHeight);
            if (v.size === 'fit') { W = em.width * .75 + 2 * v.m; H = em.height * .75 + 2 * v.m; } else { [W, H] = SIZES[v.size]; if (land) [W, H] = [H, W]; }
            const pg = doc.addPage([W, H]); const s = Math.min((W - 2 * v.m) / em.width, (H - 2 * v.m) / em.height); const w = em.width * s, hh = em.height * s; pg.drawImage(em, { x: (W - w) / 2, y: (H - hh) / 2, width: w, height: hh });
          }
          await savePdf(doc, files.length === 1 ? h.base(files[0].name) + '.pdf' : 'images.pdf');
        });
      } },
    { id: 'pdf-watermark', name: 'Watermark PDF', desc: 'Stamp text such as DRAFT or CONFIDENTIAL across every page.', kw: 'stamp confidential draft text overlay', accepts: ['pdf'],
      run: root => onePdf(root, { fields: [{ id: 't', label: 'Text', value: 'CONFIDENTIAL' }, { id: 'size', label: 'Font size', type: 'number', value: 60 }, { id: 'op', label: 'Opacity %', type: 'range', value: 20 }, { id: 'rot', label: 'Angle °', type: 'number', value: 45 }, { id: 'col', label: 'Colour', type: 'color', value: '#d4291b' }, { id: 'r', label: 'Pages (blank = all)', value: '' }],
        go: async (doc, v, f) => { const font = await doc.embedFont(PDFLib.StandardFonts.HelveticaBold); const n = doc.getPageCount(); const idx = v.r.trim() ? ranges(v.r, n) : [...Array(n).keys()]; for (const i of idx) { const pg = doc.getPage(i); const { width: W, height: H } = pg.getSize(); const tw = font.widthOfTextAtSize(v.t, v.size); const a = v.rot * Math.PI / 180; pg.drawText(v.t, { x: W / 2 - Math.cos(a) * tw / 2 + Math.sin(a) * v.size / 3, y: H / 2 - Math.sin(a) * tw / 2 - Math.cos(a) * v.size / 3, size: v.size, font, color: rgb(v.col), opacity: v.op / 100, rotate: PDFLib.degrees(v.rot) }); } await savePdf(doc, h.base(f.name) + '-watermarked.pdf'); } }) },
    { id: 'pdf-page-numbers', name: 'Add Page Numbers to PDF', desc: 'Number pages with your own format, position and starting number.', kw: 'paginate numbering footer header', accepts: ['pdf'],
      run: root => onePdf(root, { fields: [{ id: 'fmt', label: 'Format ({n}, {total})', value: 'Page {n} of {total}' }, { id: 'pos', label: 'Position', type: 'select', value: 'bc', options: [['bc', 'Bottom centre'], ['br', 'Bottom right'], ['bl', 'Bottom left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['tl', 'Top left']] }, { id: 'start', label: 'Start at', type: 'number', value: 1 }, { id: 'skip', label: 'Skip first N pages', type: 'number', value: 0 }, { id: 'size', label: 'Size', type: 'number', value: 10 }],
        go: async (doc, v, f) => { const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica); const pages = doc.getPages(); const total = pages.length - v.skip; pages.forEach((pg, i) => { if (i < v.skip) return; const t = v.fmt.replace(/\{n\}/g, i - v.skip + v.start).replace(/\{total\}/g, total + v.start - 1); const { width: W, height: H } = pg.getSize(); const tw = font.widthOfTextAtSize(t, v.size), m = 28; const x = v.pos[1] === 'c' ? (W - tw) / 2 : v.pos[1] === 'r' ? W - tw - m : m; const y = v.pos[0] === 'b' ? m - v.size / 2 + 6 : H - m; pg.drawText(t, { x, y, size: v.size, font, color: PDFLib.rgb(.2, .2, .2) }); }); await savePdf(doc, h.base(f.name) + '-numbered.pdf'); } }) },
    { id: 'pdf-sign', name: 'Sign PDF', desc: 'Draw or type your signature and place it on any page, with an optional date.', kw: 'signature esign fill add text initials', accepts: ['pdf'],
      run: root => {
        let file = null, jsdoc = null;
        const p = h.panel(root, `<div class="cols"><div><b>1. Your signature</b><div class="row" style="margin:8px 0">${h.fieldHTML({ id: 'mode', label: 'Method', type: 'select', value: 'draw', options: [['draw', 'Draw'], ['type', 'Type']] })}${h.fieldHTML({ id: 'name', label: 'Typed name', value: 'Alex Morgan' })}${h.fieldHTML({ id: 'ink', label: 'Ink', type: 'color', value: '#1a3fb0' })}</div><canvas width="600" height="200" style="width:100%;background:#fff;border-radius:9px;touch-action:none;cursor:crosshair" data-pad></canvas><div class="row" style="margin-top:6px"><button class="btn" data-clr>Clear</button></div></div><div><b>2. Placement</b><div class="row" style="margin:8px 0">${h.fieldHTML({ id: 'page', label: 'Page', type: 'number', value: 1, min: 1 })}${h.fieldHTML({ id: 'w', label: 'Width %', type: 'range', value: 30, min: 5, max: 80 })}${h.fieldHTML({ id: 'date', label: 'Add today’s date', type: 'checkbox', value: true })}</div><p class="muted">Tap on the page preview to place the signature.</p><div data-pv style="position:relative"></div></div></div><div class="row" style="margin-top:12px"><button class="btn pri" data-go disabled>Save signed PDF</button></div>`);
        const pad = h.$('[data-pad]', p), px = pad.getContext('2d'); let drawing = false, drawn = false, pos = { x: .6, y: .85 };
        const clear = () => { px.clearRect(0, 0, 600, 200); drawn = false; };
        const typed = () => { const v = h.readFields(p, [{ id: 'name' }, { id: 'ink', type: 'color' }]); clear(); px.fillStyle = v.ink; px.font = 'italic 72px "Brush Script MT","Segoe Script","Snell Roundhand",cursive'; px.textBaseline = 'middle'; px.fillText(v.name, 20, 105); drawn = true; };
        const pt = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * 600 / r.width, (e.clientY - r.top) * 200 / r.height]; };
        pad.onpointerdown = e => { if (h.$('#f-mode', p).value !== 'draw') return; pad.setPointerCapture(e.pointerId); drawing = true; px.beginPath(); px.moveTo(...pt(e)); px.lineWidth = 4; px.lineCap = 'round'; px.lineJoin = 'round'; px.strokeStyle = h.$('#f-ink', p).value; };
        pad.onpointermove = e => { if (!drawing) return; px.lineTo(...pt(e)); px.stroke(); drawn = true; };
        pad.onpointerup = () => { drawing = false; preview(); };
        h.$('[data-clr]', p).onclick = () => { clear(); preview(); };
        p.addEventListener('input', e => { if (['f-name', 'f-ink', 'f-mode'].includes(e.target.id) && h.$('#f-mode', p).value === 'type') typed(); preview(); });
        p.addEventListener('change', e => { if (e.target.id === 'f-mode') { clear(); if (e.target.value === 'type') typed(); } preview(); });
        const trimmed = () => { const d = px.getImageData(0, 0, 600, 200).data; let x0 = 600, y0 = 200, x1 = 0, y1 = 0; for (let y = 0; y < 200; y++) for (let x = 0; x < 600; x++) if (d[(y * 600 + x) * 4 + 3] > 10) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } if (x1 <= x0) return null; const c = h.canvas(x1 - x0 + 8, y1 - y0 + 8); c.getContext('2d').drawImage(pad, x0 - 4, y0 - 4, c.width, c.height, 0, 0, c.width, c.height); return c; };
        const preview = async () => {
          if (!jsdoc) return; const v = h.readFields(p, [{ id: 'page', type: 'number' }, { id: 'w', type: 'range' }, { id: 'date', type: 'checkbox' }]); const n = Math.max(1, Math.min(jsdoc.numPages, v.page | 0));
          const c = await render(jsdoc, n, 1); c.className = 'preview'; c.style.cursor = 'copy'; const x = c.getContext('2d'); const s = trimmed();
          if (s) { const w = c.width * v.w / 100, hh = w * s.height / s.width; x.drawImage(s, pos.x * c.width - w / 2, pos.y * c.height - hh / 2, w, hh); if (v.date) { x.fillStyle = '#222'; x.font = `${Math.max(10, c.width / 55)}px Helvetica,Arial`; x.fillText(new Date().toLocaleDateString(), pos.x * c.width - w / 2, pos.y * c.height + hh / 2 + c.width / 45); } }
          c.onclick = e => { const r = c.getBoundingClientRect(); pos = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; preview(); };
          const pv = h.$('[data-pv]', p); pv.innerHTML = ''; pv.appendChild(c); h.$('[data-go]', p).disabled = !s;
        };
        root.insertBefore(h.drop(null, { accept: 'application/pdf,.pdf', onFiles: async ([f]) => { file = f; jsdoc = await pdfjsDoc(f); h.$('#f-page', p).max = jsdoc.numPages; preview(); } }), p);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => {
          const doc = await load(file); const v = h.readFields(p, [{ id: 'page', type: 'number' }, { id: 'w', type: 'range' }, { id: 'date', type: 'checkbox' }]); const pg = doc.getPage(Math.max(1, Math.min(doc.getPageCount(), v.page | 0)) - 1); const { width: W, height: H } = pg.getSize();
          const s = trimmed(); const png = await doc.embedPng(new Uint8Array(await (await h.toBlob(s)).arrayBuffer())); const w = W * v.w / 100, hh = w * s.height / s.width;
          pg.drawImage(png, { x: pos.x * W - w / 2, y: H - pos.y * H - hh / 2, width: w, height: hh });
          if (v.date) { const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica); pg.drawText(new Date().toLocaleDateString(), { x: pos.x * W - w / 2, y: H - pos.y * H - hh / 2 - W / 45, size: Math.max(8, W / 55), font, color: PDFLib.rgb(.13, .13, .13) }); }
          await savePdf(doc, h.base(file.name) + '-signed.pdf');
        });
      } },
    { id: 'pdf-add-text', name: 'Add Text to PDF', desc: 'Type text onto any page at the spot you tap: fill in forms that have no fields.', kw: 'write type annotate fill form edit', accepts: ['pdf'],
      run: root => {
        let file = null, jsdoc = null, items = [];
        const p = h.panel(root, `<div class="row">${h.fieldHTML({ id: 'page', label: 'Page', type: 'number', value: 1, min: 1 })}${h.fieldHTML({ id: 't', label: 'Text to place', value: 'Text here' })}${h.fieldHTML({ id: 'size', label: 'Size', type: 'number', value: 12 })}${h.fieldHTML({ id: 'col', label: 'Colour', type: 'color', value: '#000000' })}<button class="btn" data-undo>Undo last</button><button class="btn pri" data-go disabled>Save PDF</button></div><p class="muted">Tap the page to place the text there. Each tap adds another.</p><div data-pv></div>`);
        let scale = 1.4;
        const preview = async () => { if (!jsdoc) return; const n = Math.max(1, Math.min(jsdoc.numPages, h.$('#f-page', p).value | 0)); const c = await render(jsdoc, n, scale); c.className = 'preview'; c.style.cursor = 'text'; const x = c.getContext('2d'); items.filter(i => i.page === n).forEach(i => { x.fillStyle = i.col; x.font = `${i.size * scale}px Helvetica,Arial`; x.fillText(i.t, i.x * scale, i.y * scale); }); c.onclick = e => { const r = c.getBoundingClientRect(); const v = h.readFields(p, [{ id: 't' }, { id: 'size', type: 'number' }, { id: 'col', type: 'color' }]); items.push({ page: n, x: (e.clientX - r.left) * c.width / r.width / scale, y: (e.clientY - r.top) * c.height / r.height / scale, t: v.t, size: v.size || 12, col: v.col }); h.$('[data-go]', p).disabled = false; preview(); }; const pv = h.$('[data-pv]', p); pv.innerHTML = ''; pv.appendChild(c); };
        h.$('#f-page', p).oninput = preview; h.$('[data-undo]', p).onclick = () => { items.pop(); preview(); };
        root.insertBefore(h.drop(null, { accept: 'application/pdf,.pdf', onFiles: async ([f]) => { file = f; jsdoc = await pdfjsDoc(f); items = []; preview(); } }), p);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { const doc = await load(file); const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica); for (const i of items) { const pg = doc.getPage(i.page - 1); const H = pg.getSize().height; pg.drawText(i.t, { x: i.x, y: H - i.y, size: i.size, font, color: rgb(i.col) }); } await savePdf(doc, h.base(file.name) + '-edited.pdf'); });
      } },
    { id: 'pdf-form-fill', name: 'Fill PDF Form', desc: 'Fill in a PDF’s form fields, then optionally flatten them so they can’t be edited.', kw: 'form fields fillable flatten acroform', accepts: ['pdf'],
      run: root => {
        let fields = [];
        onePdf(root, { fields: [{ id: 'flat', label: 'Flatten after filling', type: 'checkbox', value: true }], onLoad: async (doc, f, p) => {
          const form = doc.getForm(); fields = form.getFields(); const ex = h.$('[data-extra]', p);
          if (!fields.length) { ex.innerHTML = '<p class="muted">This PDF has no fillable fields. Try Add Text to PDF instead.</p>'; return; }
          ex.innerHTML = `<div class="row">${fields.map((fd, i) => { const t = kind(fd), nm = fd.getName(); if (t === 'check') return `<label class="f ck"><input type="checkbox" id="pf-${i}" ${fd.isChecked() ? 'checked' : ''}><span>${esc(nm)}</span></label>`; if (t === 'choice') { const opts = fd.getOptions(); return `<label class="f"><span>${esc(nm)}</span><select id="pf-${i}"><option value=""></option>${opts.map(o => `<option>${esc(o)}</option>`).join('')}</select></label>`; } if (t === 'text') return `<label class="f"><span>${esc(nm)}</span><input type="text" id="pf-${i}" value="${esc(fd.getText() || '')}"></label>`; return ''; }).join('')}</div>`;
        }, go: async (doc, v, f, p) => {
          const form = doc.getForm(); form.getFields().forEach((fd, i) => { const e = h.$('#pf-' + i, p); if (!e) return; const t = kind(fd); try { if (t === 'check') e.checked ? fd.check() : fd.uncheck(); else if (t === 'text') fd.setText(e.value); else if (e.value) fd.select(e.value); } catch (er) { } });
          if (v.flat) form.flatten(); await savePdf(doc, h.base(f.name) + '-filled.pdf');
        } });
      } },
    { id: 'pdf-to-text', name: 'PDF to Text', desc: 'Pull all the text out of a PDF so you can copy, search or save it.', kw: 'extract text copy convert txt', accepts: ['pdf'],
      run: root => {
        const p = h.panel(root, `<div class="row"><button class="btn" data-c disabled>Copy</button><button class="btn" data-s disabled>Save .txt</button><span class="muted" data-i></span></div><textarea style="margin-top:12px;min-height:360px" readonly></textarea>`);
        let name = 'text';
        root.insertBefore(h.drop(null, { accept: 'application/pdf,.pdf', onFiles: async ([f]) => { name = h.base(f.name); const ta = h.$('textarea', p); ta.value = 'Reading…'; const d = await pdfjsDoc(f); let out = ''; for (let i = 1; i <= d.numPages; i++) { const tc = await (await d.getPage(i)).getTextContent(); let line = '', last = null; for (const it of tc.items) { if (last && Math.abs(it.transform[5] - last) > 2) { out += line.trimEnd() + '\n'; line = ''; } line += it.str + (it.hasEOL ? '\n' : ''); last = it.transform[5]; } out += line + `\n\n--- page ${i} ---\n\n`; } ta.value = out.trim(); h.$('[data-i]', p).textContent = `${d.numPages} pages · ${out.split(/\s+/).filter(Boolean).length} words${out.replace(/[-\s\d]|page/g, '').length < 20 ? ' · this looks like a scanned PDF with no text layer' : ''}`; h.$$('button', p).forEach(b => b.disabled = false); } }), p);
        h.$('[data-c]', p).onclick = () => h.copy(h.$('textarea', p).value); h.$('[data-s]', p).onclick = () => h.save(h.$('textarea', p).value, name + '.txt');
      } },
    { id: 'pdf-to-images', name: 'PDF to Images', desc: 'Save each PDF page as a PNG or JPG at the resolution you pick.', kw: 'pdf to jpg pdf to png convert pages render', accepts: ['pdf'],
      run: root => {
        let file = null;
        const fields = [{ id: 'dpi', label: 'Resolution', type: 'select', value: 150, options: [[72, '72 dpi (screen)'], [150, '150 dpi'], [200, '200 dpi'], [300, '300 dpi (print)']] }, { id: 'fmt', label: 'Format', type: 'select', value: 'png', options: [['png', 'PNG'], ['jpeg', 'JPG']] }, { id: 'r', label: 'Pages (blank = all)', value: '' }];
        const p = h.panel(root, `<div class="row">${fields.map(h.fieldHTML).join('')}<button class="btn pri" data-go disabled>Convert and save</button></div><div class="thumbs" style="margin-top:12px"></div>`);
        root.insertBefore(h.drop(null, { accept: 'application/pdf,.pdf', onFiles: async ([f]) => { file = f; h.$('[data-go]', p).disabled = false; const d = await pdfjsDoc(f); const g = h.$('.thumbs', p); g.innerHTML = ''; for (let i = 1; i <= Math.min(d.numPages, 12); i++) { const fg = document.createElement('figure'); fg.appendChild(await render(d, i, .25)); fg.insertAdjacentHTML('beforeend', 'Page ' + i); g.appendChild(fg); } if (d.numPages > 12) g.insertAdjacentHTML('beforeend', `<figure>+${d.numPages - 12} more</figure>`); } }), p);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { const v = h.readFields(p, fields); const d = await pdfjsDoc(file); const idx = v.r.trim() ? ranges(v.r, d.numPages) : [...Array(d.numPages).keys()]; const out = []; const mime = v.fmt === 'png' ? 'image/png' : 'image/jpeg'; for (const i of idx) { const c = await render(d, i + 1, (+v.dpi) / 72); if (mime === 'image/jpeg') { const c2 = h.canvas(c.width, c.height), x = c2.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c2.width, c2.height); x.drawImage(c, 0, 0); out.push({ name: `${h.base(file.name)}-p${i + 1}.jpg`, data: await h.toBlob(c2, mime, .9) }); } else out.push({ name: `${h.base(file.name)}-p${i + 1}.png`, data: await h.toBlob(c, mime) }); } out.length === 1 ? h.save(out[0].data, out[0].name) : await h.saveZip(out, h.base(file.name) + '-images.zip'); });
      } },
    { id: 'pdf-compress', name: 'Compress PDF', desc: 'Make a PDF smaller. Lossless clean-up, or strong compression that turns pages into images.', kw: 'reduce size smaller shrink optimize', accepts: ['pdf'],
      run: root => onePdf(root, { button: 'Compress and save', fields: [{ id: 'mode', label: 'Method', type: 'select', value: 'strong', options: [['light', 'Lossless clean-up (keeps text)'], ['strong', 'Strong: pages become images (text not selectable)']] }, { id: 'dpi', label: 'Strong: resolution', type: 'select', value: 110, options: [[72, '72 dpi (smallest)'], [110, '110 dpi'], [150, '150 dpi'], [200, '200 dpi']] }, { id: 'q', label: 'Strong: quality', type: 'range', value: 60, min: 20, max: 95 }],
        go: async (doc, v, f, p) => {
          let bytes;
          if (v.mode === 'light') { doc.setProducer(''); doc.setCreator(''); bytes = await doc.save({ useObjectStreams: true }); }
          else { const d = await pdfjsDoc(f); const out = await PDFLib.PDFDocument.create(); for (let i = 1; i <= d.numPages; i++) { const pg = await d.getPage(i); const vp1 = pg.getViewport({ scale: 1 }); const c = await render(d, i, (+v.dpi) / 72); const c2 = h.canvas(c.width, c.height), x = c2.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c2.width, c2.height); x.drawImage(c, 0, 0); const jpg = await out.embedJpg(new Uint8Array(await (await h.toBlob(c2, 'image/jpeg', v.q / 100)).arrayBuffer())); out.addPage([vp1.width, vp1.height]).drawImage(jpg, { x: 0, y: 0, width: vp1.width, height: vp1.height }); } bytes = await out.save({ useObjectStreams: true }); }
          const pct = Math.round((1 - bytes.length / f.size) * 100);
          h.$('[data-extra]', p).innerHTML = `<p>${h.bytes(f.size)} → <b>${h.bytes(bytes.length)}</b> <span class="${pct > 0 ? 'ok' : 'err'}">${pct > 0 ? '−' + pct + '%' : 'No saving: this PDF is already compact'}</span></p>`;
          if (pct > 0) h.save(new Blob([bytes]), h.base(f.name) + '-compressed.pdf');
        } }) },
    { id: 'pdf-metadata', name: 'PDF Info & Metadata', desc: 'See page count, page sizes and hidden properties. Edit or wipe the title, author and more.', kw: 'properties author title remove metadata privacy info', accepts: ['pdf'],
      run: root => onePdf(root, { button: 'Save with these properties', fields: [{ id: 'title', label: 'Title' }, { id: 'author', label: 'Author' }, { id: 'subject', label: 'Subject' }, { id: 'keywords', label: 'Keywords' }, { id: 'creator', label: 'Creator app' }, { id: 'producer', label: 'Producer' }, { id: 'wipe', label: 'Wipe all of these', type: 'checkbox' }],
        onLoad: async (doc, f, p) => {
          const set = (id, val) => h.$('#f-' + id, p).value = val || '';
          set('title', doc.getTitle()); set('author', doc.getAuthor()); set('subject', doc.getSubject()); set('keywords', doc.getKeywords()); set('creator', doc.getCreator()); set('producer', doc.getProducer());
          const sizes = {}; doc.getPages().forEach(pg => { const { width, height } = pg.getSize(); const k = `${Math.round(width)} × ${Math.round(height)} pt (${(width / 72 * 25.4).toFixed(0)} × ${(height / 72 * 25.4).toFixed(0)} mm)`; sizes[k] = (sizes[k] || 0) + 1; });
          h.$('[data-extra]', p).innerHTML = h.stats([['Pages', doc.getPageCount()], ['File size', h.bytes(f.size)], ['Created', doc.getCreationDate()?.toLocaleString() || '-'], ['Modified', doc.getModificationDate()?.toLocaleString() || '-'], ['Form fields', doc.getForm().getFields().length]]) + '<h2>Page sizes</h2>' + h.table(Object.entries(sizes).map(([k, n]) => [k, n + ' pages']));
        },
        go: async (doc, v, f) => { const w = v.wipe; doc.setTitle(w ? '' : v.title); doc.setAuthor(w ? '' : v.author); doc.setSubject(w ? '' : v.subject); doc.setKeywords(w ? [] : v.keywords.split(/[,;]\s*/).filter(Boolean)); doc.setCreator(w ? '' : v.creator); doc.setProducer(w ? '' : v.producer); await savePdf(doc, h.base(f.name) + (w ? '-clean' : '') + '.pdf'); } }) },
    { id: 'text-to-pdf', name: 'Text to PDF', desc: 'Type or paste text and get a clean, printable PDF document.', kw: 'txt to pdf write document create notes',
      run: root => h.form(root, [{ id: 'title', label: 'Title (optional)', value: 'Notes', full: true }, { id: 't', label: 'Text', type: 'textarea', rows: 10, prose: true, value: 'Shopping list\n- Coffee\n- Oat milk\n- Batteries (AA)\n\nCall the plumber about the kitchen tap on Thursday.' }, { id: 'size', label: 'Font size', type: 'number', value: 12 }, { id: 'page', label: 'Page', type: 'select', value: 'a4', options: [['a4', 'A4'], ['letter', 'US Letter']] }, { id: 'font', label: 'Font', type: 'select', value: 'Helvetica', options: [['Helvetica', 'Sans'], ['TimesRoman', 'Serif'], ['Courier', 'Monospace']] }],
        async (v, out) => { out.innerHTML = ''; out.appendChild(h.btn('Create PDF', async () => {
          await lib(); const doc = await PDFLib.PDFDocument.create(); const font = await doc.embedFont(PDFLib.StandardFonts[v.font]), bold = await doc.embedFont(PDFLib.StandardFonts[v.font === 'Helvetica' ? 'HelveticaBold' : v.font === 'Courier' ? 'CourierBold' : 'TimesRomanBold']);
          const [W, H] = SIZES[v.page], M = 56, S = v.size || 12, LH = S * 1.45; let pg = doc.addPage([W, H]), y = H - M;
          const clean = s => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
          if (v.title) { pg.drawText(clean(v.title), { x: M, y: y - S * 1.6, size: S * 1.6, font: bold }); y -= S * 3; }
          for (const para of v.t.split('\n')) { const words = clean(para).split(' '); let line = ''; const flush = () => { if (y < M) { pg = doc.addPage([W, H]); y = H - M; } pg.drawText(line, { x: M, y: y - S, size: S, font }); y -= LH; line = ''; }; for (const w of words) { const t = line ? line + ' ' + w : w; if (font.widthOfTextAtSize(t, S) > W - 2 * M && line) { flush(); line = w; } else line = t; } flush(); }
          await savePdf(doc, (v.title || 'document').replace(/[^\w -]/g, '') + '.pdf');
        }, true)); out.insertAdjacentHTML('beforeend', '<p class="muted">Built-in PDF fonts support Western European characters; others show as “?”.</p>'); }) }
  ]);
  T.pdf = { load, pdfjsDoc, render, savePdf, SIZES, rgb };
})();
