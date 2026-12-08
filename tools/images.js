(function () {
  const h = T.h, esc = h.esc;
  const FMT = { png: ['image/png', 'png'], jpeg: ['image/jpeg', 'jpg'], webp: ['image/webp', 'webp'] };
  const fmtOf = (choice, file) => {
    if (choice && choice !== 'keep') return FMT[choice];
    const t = file && file.type; if (t === 'image/jpeg') return FMT.jpeg; if (t === 'image/webp') return FMT.webp; return FMT.png;
  };
  const fmtField = (value = 'keep', withKeep = true) => ({ id: 'format', label: 'Save as', type: 'select', value, options: [...(withKeep ? [['keep', 'Same as original']] : []), ['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']] });
  const draw = (img, w, ht, bg) => { const c = h.canvas(w, ht); const x = c.getContext('2d'); if (bg) { x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height); } x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height); return c; };

  // Batch processor: many files in, many files out.
  function batch(root, o) {
    const fields = o.fields;
    const p = h.panel(root, `<div class="row">${fields.map(h.fieldHTML).join('')}</div>`);
    const listP = h.panel(root, `<div class="row" style="justify-content:space-between;margin-bottom:10px"><b>Results</b><span class="row"><button class="btn" data-re>Re-run</button><button class="btn pri" data-all disabled>Save all as ZIP</button></span></div><div class="files"><div class="muted">Add images to begin.</div></div>`);
    const list = h.$('.files', listP); let files = [], results = [];
    const run = async () => {
      if (!files.length) return;
      const v = h.readFields(p, fields); results = []; list.innerHTML = '';
      let tin = 0, tout = 0;
      for (const f of files) {
        const row = h.div(`<span>${esc(f.name)}</span><span class="muted">working…</span>`, 'file'); list.appendChild(row);
        try {
          const img = await h.img(f); const r = await o.process(f, img, v);
          results.push(r); tin += f.size; tout += r.blob.size;
          const pct = Math.round((1 - r.blob.size / f.size) * 100);
          row.innerHTML = `<span>${esc(r.name)}</span><span class="muted">${h.bytes(f.size)} → ${h.bytes(r.blob.size)} ${r.dim ? '· ' + r.dim : ''} <b class="${pct > 0 ? 'ok' : 'err'}">${pct > 0 ? '−' + pct : '+' + (-pct)}%</b></span>`;
          row.appendChild(h.btn('Save', () => h.save(r.blob, r.name)));
        } catch (e) { row.innerHTML = `<span>${esc(f.name)}</span><span class="err">${esc(e.message)}</span>`; }
      }
      if (results.length > 1) list.insertAdjacentHTML('afterbegin', `<div class="muted">Total ${h.bytes(tin)} → ${h.bytes(tout)}</div>`);
      h.$('[data-all]', listP).disabled = !results.length;
    };
    h.$('[data-re]', listP).onclick = run;
    h.$('[data-all]', listP).onclick = () => results.length === 1 ? h.save(results[0].blob, results[0].name) : h.saveZip(results.map(r => ({ name: r.name, data: r.blob })), (o.zipName || 'images') + '.zip');
    p.addEventListener('change', run);
    const dz = h.drop(null, { accept: 'image/*', multiple: true, label: 'Choose images or drop them here', hint: 'You can also paste an image. Nothing is uploaded.', onFiles: fs => { files = fs; run(); } });
    root.insertBefore(dz, p);
  }

  // Single-image editor with live preview.
  function single(root, o) {
    const fields = o.fields || [];
    let img = null, file = null;
    const p = h.panel(root, `<div class="row">${fields.map(h.fieldHTML).join('')}</div>${o.extra || ''}<div class="row" style="margin-top:12px"><button class="btn pri" data-save disabled>Save image</button>${o.noFormat ? '' : `<label class="f" style="flex:0 1 160px">${h.fieldHTML(fmtField(o.defFormat || 'png', false)).replace(/^<label class="f">|<\/label>$/g, '')}</label>`}<span class="muted" data-info></span></div>`);
    const prevP = h.panel(root, '<div class="muted">Add an image to begin.</div>');
    let canvas = null;
    const render = async () => {
      if (!img && !o.noImage) return;
      const v = h.readFields(p, [...fields, { id: 'format', type: 'select' }]);
      try {
        canvas = await o.render(img, v, file, p);
        canvas.className = 'preview'; prevP.innerHTML = ''; prevP.appendChild(canvas);
        if (o.onPreview) o.onPreview(canvas, prevP, v);
        h.$('[data-info]', p).textContent = `${canvas.width} × ${canvas.height}px`;
        h.$('[data-save]', p).disabled = false;
      } catch (e) { prevP.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    };
    const d = h.debounce(render, 60);
    p.addEventListener('input', d); p.addEventListener('change', d);
    h.$('[data-save]', p).onclick = async () => {
      const v = h.readFields(p, [{ id: 'format', type: 'select' }]);
      const [mime, ext] = o.noFormat ? FMT.png : FMT[v.format || 'png'];
      let c = canvas; if (mime === 'image/jpeg') { const c2 = h.canvas(c.width, c.height); const x = c2.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c2.width, c2.height); x.drawImage(c, 0, 0); c = c2; }
      h.save(await h.toBlob(c, mime, 0.92), (file ? h.base(file.name) : 'image') + (o.suffix || '') + '.' + ext);
    };
    if (!o.noImage) {
      const dz = h.drop(null, { accept: o.accept || 'image/*', label: o.dropLabel, onFiles: async fs => { file = fs[0]; try { img = await h.img(file); if (o.onLoad) o.onLoad(img, p); render(); } catch (e) { prevP.innerHTML = `<p class="err">${esc(e.message)}</p>`; } } });
      root.insertBefore(dz, p);
    } else render();
    return { p, prevP, render, get img() { return img; } };
  }
  T.imgSingle = single;

  // tiny EXIF reader for JPEG
  function readExif(buf) {
    const v = new DataView(buf); if (v.getUint16(0) !== 0xFFD8) return null;
    let o = 2; while (o < v.byteLength - 4) {
      const m = v.getUint16(o); const len = v.getUint16(o + 2);
      if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) return parseTiff(v, o + 10);
      if ((m & 0xFF00) !== 0xFF00) break; o += 2 + len;
    }
    return null;
  }
  function parseTiff(v, s) {
    const le = v.getUint16(s) === 0x4949; const u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
    const names = { 0x010F: 'Camera make', 0x0110: 'Camera model', 0x0132: 'Modified', 0x9003: 'Taken', 0x0131: 'Software', 0x8827: 'ISO', 0x829A: 'Exposure', 0x829D: 'F-number', 0x920A: 'Focal length', 0xA434: 'Lens', 0x0112: 'Orientation', 0x013B: 'Artist', 0x8298: 'Copyright' };
    const out = {}; let gps = false;
    const ifd = (p, depth) => {
      if (depth > 3 || p + 2 > v.byteLength) return; const n = u16(p);
      for (let i = 0; i < n; i++) {
        const e = p + 2 + i * 12; if (e + 12 > v.byteLength) return; const tag = u16(e), type = u16(e + 2), cnt = u32(e + 4), vo = e + 8;
        if (tag === 0x8769) { ifd(s + u32(vo), depth + 1); continue; }
        if (tag === 0x8825) { gps = true; continue; }
        if (!names[tag]) continue;
        try {
          if (type === 2) { const off = cnt > 4 ? s + u32(vo) : vo; let str = ''; for (let k = 0; k < cnt - 1; k++) str += String.fromCharCode(v.getUint8(off + k)); out[names[tag]] = str.trim(); }
          else if (type === 3) out[names[tag]] = u16(vo);
          else if (type === 4) out[names[tag]] = u32(vo);
          else if (type === 5) { const off = s + u32(vo); const a = u32(off), b = u32(off + 4); out[names[tag]] = tag === 0x829A && a < b ? `1/${Math.round(b / a)} s` : +(a / b).toFixed(2); }
        } catch (e) { }
      }
    };
    ifd(s + u32(s + 4), 0);
    if (gps) out['GPS location'] = 'Present (reveals where the photo was taken)';
    return out;
  }
  T.readExif = readExif;

  T.add('images', [
    { id: 'image-compress', name: 'Compress Image', desc: 'Shrink JPG, PNG and WebP files with a quality slider. Batch supported.', kw: 'reduce size smaller optimize tinypng', accepts: ['image'],
      run: root => batch(root, { zipName: 'compressed', fields: [{ id: 'q', label: 'Quality', type: 'range', value: 75, min: 10, max: 100 }, { id: 'format', label: 'Save as', type: 'select', value: 'auto', options: [['auto', 'Best (JPG or WebP)'], ['jpeg', 'JPG'], ['webp', 'WebP'], ['png', 'PNG (lossless)']] }, { id: 'max', label: 'Max width (px, optional)', type: 'number', value: '', ph: 'e.g. 1920' }],
        process: async (f, img, v) => {
          let w = img.naturalWidth, ht = img.naturalHeight; if (v.max > 0 && w > v.max) { ht = ht * v.max / w; w = v.max; }
          const choice = v.format === 'auto' ? (f.type === 'image/png' ? 'webp' : 'jpeg') : v.format;
          const [mime, ext] = FMT[choice]; const c = draw(img, w, ht, mime === 'image/jpeg' ? '#fff' : null);
          return { blob: await h.toBlob(c, mime, v.q / 100), name: h.base(f.name) + '-min.' + ext, dim: `${c.width}×${c.height}` };
        } }) },
    { id: 'image-resize', name: 'Resize Image', desc: 'Set exact pixels or a percentage, with aspect ratio locked. Batch supported.', kw: 'scale dimensions width height shrink enlarge', accepts: ['image'],
      run: root => batch(root, { zipName: 'resized', fields: [{ id: 'mode', label: 'Resize by', type: 'select', value: 'w', options: [['w', 'Width'], ['h', 'Height'], ['pct', 'Percentage'], ['exact', 'Exact size (may stretch)'], ['fit', 'Fit inside box']] }, { id: 'w', label: 'Width px', type: 'number', value: 1080 }, { id: 'h', label: 'Height px', type: 'number', value: 1080 }, { id: 'pct', label: 'Percent', type: 'number', value: 50 }, fmtField()],
        process: async (f, img, v) => {
          const W = img.naturalWidth, H = img.naturalHeight; let w = W, ht = H;
          if (v.mode === 'w') { w = v.w; ht = H * v.w / W; } else if (v.mode === 'h') { ht = v.h; w = W * v.h / H; } else if (v.mode === 'pct') { w = W * v.pct / 100; ht = H * v.pct / 100; } else if (v.mode === 'exact') { w = v.w; ht = v.h; } else { const s = Math.min(v.w / W, v.h / H); w = W * s; ht = H * s; }
          if (!(w > 0 && ht > 0)) throw new Error('Enter a size above zero');
          const [mime, ext] = fmtOf(v.format, f); const c = draw(img, w, ht, mime === 'image/jpeg' ? '#fff' : null);
          return { blob: await h.toBlob(c, mime, 0.92), name: `${h.base(f.name)}-${c.width}x${c.height}.${ext}`, dim: `${c.width}×${c.height}` };
        } }) },
    { id: 'image-convert', name: 'Convert Image Format', desc: 'Turn PNG, JPG, WebP, GIF, BMP or SVG into PNG, JPG or WebP. Batch supported.', kw: 'png to jpg jpg to png webp heic converter', accepts: ['image'],
      run: root => batch(root, { zipName: 'converted', fields: [fmtField('jpeg', false), { id: 'q', label: 'Quality (JPG/WebP)', type: 'range', value: 90, min: 10, max: 100 }, { id: 'bg', label: 'Background for JPG', type: 'color', value: '#ffffff' }],
        process: async (f, img, v) => { const [mime, ext] = FMT[v.format]; const c = draw(img, img.naturalWidth || 1024, img.naturalHeight || 1024, mime === 'image/jpeg' ? v.bg : null); return { blob: await h.toBlob(c, mime, v.q / 100), name: h.base(f.name) + '.' + ext, dim: `${c.width}×${c.height}` }; } }) },
    { id: 'exif-remover', name: 'Remove Photo Metadata', desc: 'Strip EXIF data such as GPS location, camera and dates from photos. Batch supported.', kw: 'exif gps privacy location strip clean metadata', accepts: ['image'],
      run: root => batch(root, { zipName: 'clean', fields: [{ id: 'q', label: 'Quality', type: 'range', value: 95, min: 50, max: 100 }],
        process: async (f, img, v) => { const [mime, ext] = fmtOf('keep', f); const c = draw(img, img.naturalWidth, img.naturalHeight, mime === 'image/jpeg' ? '#fff' : null); return { blob: await h.toBlob(c, mime, v.q / 100), name: h.base(f.name) + '-clean.' + ext, dim: 'metadata removed' }; } }) },
    { id: 'image-info', name: 'Image Info & EXIF Viewer', desc: 'See dimensions, file size, aspect ratio and hidden EXIF data like camera and GPS.', kw: 'metadata exif viewer details resolution', accepts: ['image'],
      run: root => {
        const out = h.panel(root, '<div class="muted">Add an image to inspect it.</div>');
        root.insertBefore(h.drop(null, { accept: 'image/*', onFiles: async ([f]) => {
          const img = await h.img(f); const W = img.naturalWidth, H = img.naturalHeight; const g = (a, b) => b ? g(b, a % b) : a; const d = g(W, H);
          const exif = f.type === 'image/jpeg' || /\.jpe?g$/i.test(f.name) ? readExif(await h.fileBuf(f)) : null;
          out.innerHTML = h.stats([['Dimensions', `${W} × ${H}`], ['File size', h.bytes(f.size)], ['Type', f.type || h.ext(f.name)], ['Aspect ratio', `${W / d}:${H / d}`], ['Megapixels', (W * H / 1e6).toFixed(2)], ['Modified', f.lastModified ? new Date(f.lastModified).toLocaleString() : '-']]) +
            `<h2>EXIF data</h2>` + (exif && Object.keys(exif).length ? h.table(Object.entries(exif)) + (exif['GPS location'] ? '<p class="err">This photo contains GPS location. Use Remove Photo Metadata before sharing.</p>' : '') : '<p class="muted">No EXIF data found.</p>');
          const pv = img; pv.className = 'preview'; pv.style.marginTop = '14px'; out.appendChild(pv);
        } }), out);
      } },
    { id: 'image-crop', name: 'Crop Image', desc: 'Drag to select an area or pick an aspect ratio like 1:1, 16:9 or 4:5.', kw: 'cut trim aspect square', accepts: ['image'],
      run: root => {
        let sel = null, img = null, file = null;
        const p = h.panel(root, `<div class="row">${h.fieldHTML({ id: 'ar', label: 'Aspect ratio', type: 'select', value: 'free', options: [['free', 'Free'], ['1', '1:1 square'], ['1.7778', '16:9'], ['1.3333', '4:3'], ['0.8', '4:5 portrait'], ['0.5625', '9:16 story'], ['1.5', '3:2'], ['3', '3:1 banner']] })}${['x', 'y', 'w', 'h'].map(k => h.fieldHTML({ id: k, label: k.toUpperCase() + ' px', type: 'number', value: 0 })).join('')}${h.fieldHTML(fmtField('png', false))}<button class="btn pri" data-save disabled>Save crop</button></div><p class="muted" style="margin:8px 0 0">Drag on the image to select. Arrow keys nudge.</p>`);
        const stage = h.panel(root, '<div class="muted">Add an image to begin.</div>');
        let cv;
        const paint = () => {
          if (!img) return; const x = cv.getContext('2d'); x.drawImage(img, 0, 0);
          if (sel) { x.fillStyle = 'rgba(0,0,0,.55)'; x.beginPath(); x.rect(0, 0, cv.width, cv.height); x.rect(sel.x, sel.y, sel.w, sel.h); x.fill('evenodd'); x.strokeStyle = '#6fd6c2'; x.lineWidth = Math.max(2, cv.width / 400); x.strokeRect(sel.x, sel.y, sel.w, sel.h); }
          ['x', 'y', 'w', 'h'].forEach(k => h.$('#f-' + k, p).value = sel ? Math.round(sel[k]) : 0);
          h.$('[data-save]', p).disabled = !sel || sel.w < 1 || sel.h < 1;
        };
        const clamp = () => { if (!sel) return; sel.x = Math.max(0, Math.min(sel.x, img.naturalWidth - 1)); sel.y = Math.max(0, Math.min(sel.y, img.naturalHeight - 1)); sel.w = Math.min(sel.w, img.naturalWidth - sel.x); sel.h = Math.min(sel.h, img.naturalHeight - sel.y); };
        const applyAr = () => { const ar = parseFloat(h.$('#f-ar', p).value); if (!img) return; const W = img.naturalWidth, H = img.naturalHeight; if (!ar) { sel = sel || { x: 0, y: 0, w: W, h: H }; } else { let w = W, hh = W / ar; if (hh > H) { hh = H; w = H * ar; } sel = { x: (W - w) / 2, y: (H - hh) / 2, w, h: hh }; } paint(); };
        h.$('#f-ar', p).onchange = applyAr;
        ['x', 'y', 'w', 'h'].forEach(k => h.$('#f-' + k, p).oninput = e => { if (!sel) sel = { x: 0, y: 0, w: 0, h: 0 }; sel[k] = +e.target.value || 0; clamp(); paint(); });
        root.insertBefore(h.drop(null, { accept: 'image/*', onFiles: async ([f]) => {
          file = f; img = await h.img(f); cv = h.canvas(img.naturalWidth, img.naturalHeight); cv.className = 'preview'; cv.style.touchAction = 'none'; cv.style.cursor = 'crosshair'; cv.tabIndex = 0; stage.innerHTML = ''; stage.appendChild(cv);
          let start = null;
          const pt = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height }; };
          cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); start = pt(e); sel = { x: start.x, y: start.y, w: 0, h: 0 }; };
          cv.onpointermove = e => { if (!start) return; const q = pt(e); const ar = parseFloat(h.$('#f-ar', p).value); let w = q.x - start.x, hh = q.y - start.y; if (ar) hh = Math.sign(hh || 1) * Math.abs(w) / ar; sel = { x: Math.min(start.x, start.x + w), y: Math.min(start.y, start.y + hh), w: Math.abs(w), h: Math.abs(hh) }; clamp(); paint(); };
          cv.onpointerup = () => { start = null; if (sel && sel.w < 4) applyAr(); };
          cv.onkeydown = e => { if (!sel) return; const s = e.shiftKey ? 10 : 1; const m = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (m) { e.preventDefault(); sel.x += m[0]; sel.y += m[1]; clamp(); paint(); } };
          sel = null; applyAr();
        } }), p);
        h.$('[data-save]', p).onclick = async () => { const [mime, ext] = FMT[h.$('#f-format', p).value]; const c = h.canvas(sel.w, sel.h); const x = c.getContext('2d'); if (mime === 'image/jpeg') { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); } x.drawImage(img, sel.x, sel.y, sel.w, sel.h, 0, 0, c.width, c.height); h.save(await h.toBlob(c, mime), h.base(file.name) + '-crop.' + ext); };
      } },
    { id: 'image-rotate', name: 'Rotate & Flip Image', desc: 'Rotate by 90° steps or any angle, and mirror horizontally or vertically.', kw: 'turn mirror flip orientation', accepts: ['image'],
      run: root => single(root, { suffix: '-rotated', fields: [{ id: 'deg', label: 'Rotate', type: 'select', value: 90, options: [[0, '0°'], [90, '90° right'], [180, '180°'], [270, '90° left'], ['custom', 'Custom angle']] }, { id: 'ang', label: 'Custom angle °', type: 'number', value: 15 }, { id: 'fh', label: 'Flip horizontal', type: 'checkbox' }, { id: 'fv', label: 'Flip vertical', type: 'checkbox' }, { id: 'bg', label: 'Fill (custom angle)', type: 'color', value: '#000000' }, { id: 'tr', label: 'Transparent fill', type: 'checkbox', value: true }],
        render: (img, v) => {
          const a = (v.deg === 'custom' ? v.ang : +v.deg) * Math.PI / 180, W = img.naturalWidth, H = img.naturalHeight;
          const cw = Math.abs(W * Math.cos(a)) + Math.abs(H * Math.sin(a)), ch = Math.abs(W * Math.sin(a)) + Math.abs(H * Math.cos(a));
          const c = h.canvas(cw, ch), x = c.getContext('2d'); if (!v.tr) { x.fillStyle = v.bg; x.fillRect(0, 0, c.width, c.height); }
          x.translate(c.width / 2, c.height / 2); x.rotate(a); x.scale(v.fh ? -1 : 1, v.fv ? -1 : 1); x.drawImage(img, -W / 2, -H / 2); return c;
        } }) },
    { id: 'photo-filters', name: 'Photo Filters & Adjust', desc: 'Brightness, contrast, saturation, warmth, blur, grayscale, sepia and presets.', kw: 'edit adjust brightness contrast filter editor black white', accepts: ['image'],
      run: root => {
        const presets = { none: [100, 100, 100, 0, 0, 0, 0, 0], vivid: [105, 115, 140, 0, 0, 0, 0, 0], mono: [100, 110, 0, 0, 0, 100, 0, 0], noir: [95, 150, 0, 0, 0, 100, 0, 0], vintage: [105, 90, 80, 0, 0, 0, 45, 0], warm: [103, 100, 110, -10, 0, 0, 20, 0], cool: [100, 100, 95, 15, 0, 0, 0, 0], fade: [115, 80, 80, 0, 0, 0, 10, 0] };
        const ids = ['b', 'c', 's', 'hue', 'blur', 'g', 'sep', 'inv'];
        const s = single(root, { suffix: '-edit', fields: [{ id: 'preset', label: 'Preset', type: 'select', value: 'none', options: Object.keys(presets) }, { id: 'b', label: 'Brightness', type: 'range', value: 100, min: 0, max: 200 }, { id: 'c', label: 'Contrast', type: 'range', value: 100, min: 0, max: 200 }, { id: 's', label: 'Saturation', type: 'range', value: 100, min: 0, max: 300 }, { id: 'hue', label: 'Hue shift', type: 'range', value: 0, min: -180, max: 180 }, { id: 'blur', label: 'Blur', type: 'range', value: 0, min: 0, max: 20, step: 0.5 }, { id: 'g', label: 'Grayscale', type: 'range', value: 0 }, { id: 'sep', label: 'Sepia', type: 'range', value: 0 }, { id: 'inv', label: 'Invert', type: 'range', value: 0 }],
          render: (img, v) => { const c = h.canvas(img.naturalWidth, img.naturalHeight), x = c.getContext('2d'); x.filter = `brightness(${v.b}%) contrast(${v.c}%) saturate(${v.s}%) hue-rotate(${v.hue}deg) blur(${v.blur}px) grayscale(${v.g}%) sepia(${v.sep}%) invert(${v.inv}%)`; x.drawImage(img, 0, 0); return c; } });
        h.$('#f-preset', s.p).addEventListener('change', e => { presets[e.target.value].forEach((val, i) => h.$('#f-' + ids[i], s.p).value = val); });
      } },
    { id: 'image-to-base64', name: 'Image to Base64', desc: 'Turn an image into a data URI for HTML, CSS or JSON.', kw: 'data uri encode inline embed', accepts: ['image'],
      run: root => {
        const out = h.panel(root, '<div class="muted">Add an image.</div>');
        root.insertBefore(h.drop(null, { accept: 'image/*', onFiles: async ([f]) => {
          const uri = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); });
          const variants = [['Data URI', uri], ['HTML', `<img src="${uri}" alt="">`], ['CSS', `background-image: url("${uri}");`], ['Base64 only', uri.split(',')[1]]];
          out.innerHTML = `<p class="muted">${h.bytes(f.size)} → ${h.bytes(uri.length)} as text</p>` + variants.map(([k], i) => `<div style="margin-top:12px"><div class="row" style="justify-content:space-between"><b>${k}</b><button class="btn" data-i="${i}">Copy</button></div><div class="out" style="max-height:120px;margin-top:6px">${esc(variants[i][1].slice(0, 3000))}${variants[i][1].length > 3000 ? '…' : ''}</div></div>`).join('');
          h.$$('[data-i]', out).forEach(b => b.onclick = () => h.copy(variants[b.dataset.i][1]));
        } }), out);
      } },
    { id: 'base64-to-image', name: 'Base64 to Image', desc: 'Paste a data URI or Base64 string and get the image back.', kw: 'decode data uri preview',
      run: root => {
        const p = h.panel(root, `${h.fieldHTML({ id: 'b', label: 'Base64 or data URI', type: 'textarea', ph: 'data:image/png;base64,iVBOR…' })}<div class="row" style="margin-top:10px"><button class="btn pri" data-save disabled>Save image</button><span class="muted" data-i></span></div><div data-pv style="margin-top:12px"></div>`);
        let blob = null;
        h.$('#f-b', p).oninput = async e => {
          let s = e.target.value.trim(); const pv = h.$('[data-pv]', p); pv.innerHTML = ''; blob = null; h.$('[data-save]', p).disabled = true; if (!s) return;
          let mime = 'image/png'; const m = s.match(/^data:([^;,]+)(;base64)?,/); if (m) { mime = m[1]; s = s.slice(m[0].length); }
          try { const bin = atob(s.replace(/\s/g, '')); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); if (!m) { if (u[0] === 0xFF) mime = 'image/jpeg'; else if (u[0] === 0x47) mime = 'image/gif'; else if (u[0] === 0x52) mime = 'image/webp'; else if (u[0] === 0x3C) mime = 'image/svg+xml'; } blob = new Blob([u], { type: mime }); const img = await h.img(blob); img.className = 'preview'; pv.appendChild(img); h.$('[data-i]', p).textContent = `${img.naturalWidth} × ${img.naturalHeight} · ${h.bytes(blob.size)}`; h.$('[data-save]', p).disabled = false; }
          catch (err) { pv.innerHTML = '<p class="err">That is not a valid image in Base64.</p>'; }
        };
        h.$('[data-save]', p).onclick = () => h.save(blob, 'image.' + ({ 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' }[blob.type] || 'png'));
      } },
    { id: 'favicon-generator', name: 'Favicon Generator', desc: 'Make favicon.ico plus every PNG icon size for websites and apps.', kw: 'ico icon apple touch pwa app icon', accepts: ['image'],
      run: root => {
        const sizes = [16, 32, 48, 64, 128, 180, 192, 256, 512];
        const p = h.panel(root, `<div class="row">${h.fieldHTML({ id: 'pad', label: 'Padding %', type: 'range', value: 0, min: 0, max: 30 })}${h.fieldHTML({ id: 'bg', label: 'Background', type: 'color', value: '#ffffff' })}${h.fieldHTML({ id: 'tr', label: 'Transparent', type: 'checkbox', value: true })}${h.fieldHTML({ id: 'rad', label: 'Corner radius %', type: 'range', value: 0, min: 0, max: 50 })}<button class="btn pri" data-zip disabled>Save all as ZIP</button></div><div class="thumbs" style="margin-top:14px"></div><h2>HTML to paste in &lt;head&gt;</h2><div class="out" data-html></div>`);
        let img = null;
        const html = `<link rel="icon" href="/favicon.ico" sizes="any">\n<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n<link rel="manifest" href="/site.webmanifest">`;
        h.$('[data-html]', p).textContent = html;
        const make = s => { const v = h.readFields(p, [{ id: 'pad', type: 'range' }, { id: 'bg', type: 'color' }, { id: 'tr', type: 'checkbox' }, { id: 'rad', type: 'range' }]); const c = h.canvas(s, s), x = c.getContext('2d'); const r = s * v.rad / 100; x.beginPath(); x.roundRect ? x.roundRect(0, 0, s, s, r) : x.rect(0, 0, s, s); x.clip(); if (!v.tr) { x.fillStyle = v.bg; x.fillRect(0, 0, s, s); } const pad = s * v.pad / 100, a = img.naturalWidth / img.naturalHeight; let w = s - 2 * pad, hh = w; if (a > 1) hh = w / a; else w = hh * a; x.imageSmoothingQuality = 'high'; x.drawImage(img, (s - w) / 2, (s - hh) / 2, w, hh); return c; };
        const render = () => { if (!img) return; h.$('.thumbs', p).innerHTML = ''; for (const s of [16, 32, 180, 512]) { const c = make(s); const f = document.createElement('figure'); f.appendChild(c); f.insertAdjacentHTML('beforeend', `${s}px`); h.$('.thumbs', p).appendChild(f); } h.$('[data-zip]', p).disabled = false; };
        p.addEventListener('input', h.debounce(render, 80));
        root.insertBefore(h.drop(null, { accept: 'image/*', label: 'Choose a square logo or image', onFiles: async ([f]) => { img = await h.img(f); render(); } }), p);
        h.$('[data-zip]', p).onclick = e => h.busy(e.target, async () => {
          const pngs = {}; for (const s of sizes) pngs[s] = new Uint8Array(await (await h.toBlob(make(s))).arrayBuffer());
          const ico = [16, 32, 48]; const head = 6 + 16 * ico.length; let off = head; const parts = [];
          const dir = new DataView(new ArrayBuffer(head)); dir.setUint16(2, 1, true); dir.setUint16(4, ico.length, true);
          ico.forEach((s, i) => { const b = pngs[s], e2 = 6 + i * 16; dir.setUint8(e2, s); dir.setUint8(e2 + 1, s); dir.setUint16(e2 + 4, 1, true); dir.setUint16(e2 + 6, 32, true); dir.setUint32(e2 + 8, b.length, true); dir.setUint32(e2 + 12, off, true); off += b.length; parts.push(b); });
          const files = [{ name: 'favicon.ico', data: new Blob([dir.buffer, ...parts]) }, { name: 'apple-touch-icon.png', data: pngs[180] }, ...sizes.map(s => ({ name: s === 192 || s === 512 ? `android-chrome-${s}x${s}.png` : `favicon-${s}x${s}.png`, data: pngs[s] })), { name: 'site.webmanifest', data: JSON.stringify({ name: '', short_name: '', icons: [{ src: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' }, { src: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' }], theme_color: '#ffffff', background_color: '#ffffff', display: 'standalone' }, null, 2) }, { name: 'head-snippet.html', data: html }];
          await h.saveZip(files, 'favicons.zip');
        });
      } },
    { id: 'image-color-picker', name: 'Image Color Picker', desc: 'Tap anywhere on a photo to grab its colour, and get its main palette.', kw: 'eyedropper palette extract dominant colors hex', accepts: ['image'],
      run: root => {
        const out = h.panel(root, '<div class="muted">Add an image, then tap on it.</div>');
        root.insertBefore(h.drop(null, { accept: 'image/*', onFiles: async ([f]) => {
          const img = await h.img(f); const s = Math.min(1, 1600 / img.naturalWidth); const c = draw(img, img.naturalWidth * s, img.naturalHeight * s); c.className = 'preview'; c.style.cursor = 'crosshair';
          const x = c.getContext('2d'); const hex = (r, g, b) => '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('');
          // palette via simple 4-bit bucket counting
          const d = x.getImageData(0, 0, c.width, c.height).data, buckets = {};
          for (let i = 0; i < d.length; i += 16) { if (d[i + 3] < 128) continue; const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4; const b = buckets[k] || (buckets[k] = [0, 0, 0, 0]); b[0] += d[i]; b[1] += d[i + 1]; b[2] += d[i + 2]; b[3]++; }
          const pal = Object.values(buckets).sort((a, b) => b[3] - a[3]).map(b => [b[0] / b[3] | 0, b[1] / b[3] | 0, b[2] / b[3] | 0]).filter((c1, i, arr) => arr.slice(0, i).every(c2 => Math.abs(c1[0] - c2[0]) + Math.abs(c1[1] - c2[1]) + Math.abs(c1[2] - c2[2]) > 60)).slice(0, 8);
          out.innerHTML = `<div class="row" style="margin-bottom:12px;align-items:center"><div data-sw style="width:64px;height:64px;border-radius:10px;border:1px solid var(--line)"></div><div><div class="big" data-hex style="font-size:28px">Tap the image</div><div class="muted" data-rgb></div></div></div><b>Main colours</b><div class="swatches" style="margin:8px 0 14px">${pal.map(p => `<button class="sw" data-c="${hex(...p)}"><div style="background:${hex(...p)}"></div><span>${hex(...p)}</span></button>`).join('')}</div>`;
          out.appendChild(c); h.$$('.sw', out).forEach(b => b.onclick = () => h.copy(b.dataset.c));
          c.onclick = e => { const r = c.getBoundingClientRect(); const px = x.getImageData((e.clientX - r.left) * c.width / r.width | 0, (e.clientY - r.top) * c.height / r.height | 0, 1, 1).data; const hx = hex(px[0], px[1], px[2]); h.$('[data-sw]', out).style.background = hx; h.$('[data-hex]', out).textContent = hx; h.$('[data-rgb]', out).textContent = `rgb(${px[0]}, ${px[1]}, ${px[2]}) · tap the code area to copy`; h.copy(hx); };
        } }), out);
      } },
    { id: 'image-watermark', name: 'Watermark Image', desc: 'Stamp text on photos: corner, centre or tiled, with opacity control.', kw: 'copyright text overlay stamp protect', accepts: ['image'],
      run: root => single(root, { suffix: '-wm', defFormat: 'jpeg', fields: [{ id: 't', label: 'Text', value: '© My Name' }, { id: 'pos', label: 'Position', type: 'select', value: 'br', options: [['br', 'Bottom right'], ['bl', 'Bottom left'], ['tr', 'Top right'], ['tl', 'Top left'], ['c', 'Centre'], ['tile', 'Tiled']] }, { id: 'size', label: 'Size %', type: 'range', value: 5, min: 1, max: 20 }, { id: 'op', label: 'Opacity', type: 'range', value: 60 }, { id: 'col', label: 'Colour', type: 'color', value: '#ffffff' }, { id: 'sh', label: 'Shadow', type: 'checkbox', value: true }],
        render: (img, v) => {
          const c = draw(img, img.naturalWidth, img.naturalHeight), x = c.getContext('2d'), fs = Math.max(10, c.width * v.size / 100);
          x.font = `700 ${fs}px system-ui, sans-serif`; x.fillStyle = v.col; x.globalAlpha = v.op / 100; if (v.sh) { x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = fs / 6; }
          const tw = x.measureText(v.t).width, m = fs * .8;
          if (v.pos === 'tile') { x.save(); x.translate(c.width / 2, c.height / 2); x.rotate(-Math.PI / 6); for (let yy = -c.height; yy < c.height; yy += fs * 4) for (let xx = -c.width; xx < c.width; xx += tw + fs * 3) x.fillText(v.t, xx, yy); x.restore(); }
          else { const X = { br: c.width - tw - m, tr: c.width - tw - m, bl: m, tl: m, c: (c.width - tw) / 2 }[v.pos], Y = { br: c.height - m, bl: c.height - m, tr: m + fs, tl: m + fs, c: c.height / 2 + fs / 3 }[v.pos]; x.fillText(v.t, X, Y); }
          return c;
        } }) },
    { id: 'circle-avatar', name: 'Circle Avatar Maker', desc: 'Crop a photo into a round profile picture with zoom, position and an optional ring.', kw: 'profile picture round pfp crop circle', accepts: ['image'],
      run: root => single(root, { suffix: '-avatar', noFormat: true, fields: [{ id: 'size', label: 'Size px', type: 'number', value: 512 }, { id: 'zoom', label: 'Zoom', type: 'range', value: 100, min: 100, max: 400 }, { id: 'ox', label: 'Move left/right', type: 'range', value: 50 }, { id: 'oy', label: 'Move up/down', type: 'range', value: 50 }, { id: 'ring', label: 'Ring width', type: 'range', value: 0, min: 0, max: 40 }, { id: 'rc', label: 'Ring colour', type: 'color', value: '#6fd6c2' }],
        render: (img, v) => {
          const S = Math.max(32, Math.min(4096, v.size || 512)), c = h.canvas(S, S), x = c.getContext('2d'), W = img.naturalWidth, H = img.naturalHeight, m = Math.min(W, H) / (v.zoom / 100);
          const sx = (W - m) * v.ox / 100, sy = (H - m) * v.oy / 100, rw = S * v.ring / 400;
          x.save(); x.beginPath(); x.arc(S / 2, S / 2, S / 2 - rw, 0, 7); x.clip(); x.drawImage(img, sx, sy, m, m, 0, 0, S, S); x.restore();
          if (rw) { x.lineWidth = rw; x.strokeStyle = v.rc; x.beginPath(); x.arc(S / 2, S / 2, S / 2 - rw / 2, 0, 7); x.stroke(); }
          return c;
        } }) },
    { id: 'image-border', name: 'Add Border & Rounded Corners', desc: 'Pad a photo with a coloured border, rounded corners and a drop shadow.', kw: 'frame padding margin round corners shadow', accepts: ['image'],
      run: root => single(root, { suffix: '-framed', fields: [{ id: 'pad', label: 'Border px', type: 'number', value: 40 }, { id: 'col', label: 'Border colour', type: 'color', value: '#ffffff' }, { id: 'tr', label: 'Transparent border', type: 'checkbox' }, { id: 'rad', label: 'Corner radius px', type: 'number', value: 24 }, { id: 'sh', label: 'Shadow', type: 'range', value: 0, min: 0, max: 60 }],
        render: (img, v) => { const W = img.naturalWidth, H = img.naturalHeight, P = Math.max(0, v.pad || 0); const c = h.canvas(W + 2 * P, H + 2 * P), x = c.getContext('2d'); if (!v.tr) { x.fillStyle = v.col; x.fillRect(0, 0, c.width, c.height); } x.save(); if (v.sh) { x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = v.sh; x.shadowOffsetY = v.sh / 3; } x.beginPath(); x.roundRect ? x.roundRect(P, P, W, H, v.rad || 0) : x.rect(P, P, W, H); x.fillStyle = '#000'; x.fill(); x.restore(); x.save(); x.beginPath(); x.roundRect ? x.roundRect(P, P, W, H, v.rad || 0) : x.rect(P, P, W, H); x.clip(); x.drawImage(img, P, P); x.restore(); return c; } }) },
    { id: 'pixelate-image', name: 'Pixelate Image', desc: 'Turn a picture into chunky pixel art or blur out details.', kw: 'mosaic pixel art censor 8-bit', accepts: ['image'],
      run: root => single(root, { suffix: '-pixel', fields: [{ id: 'b', label: 'Block size', type: 'range', value: 12, min: 2, max: 80 }],
        render: (img, v) => { const W = img.naturalWidth, H = img.naturalHeight; const sm = draw(img, Math.max(1, W / v.b), Math.max(1, H / v.b)); const c = h.canvas(W, H), x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(sm, 0, 0, W, H); return c; } }) },
    { id: 'meme-maker', name: 'Meme Maker', desc: 'Add bold top and bottom captions to any picture.', kw: 'caption impact text funny', accepts: ['image'],
      run: root => single(root, { suffix: '-meme', defFormat: 'jpeg', fields: [{ id: 'top', label: 'Top text', value: 'WHEN THE APP' }, { id: 'bot', label: 'Bottom text', value: 'STORES NOTHING' }, { id: 'size', label: 'Text size', type: 'range', value: 10, min: 4, max: 20 }, { id: 'up', label: 'All caps', type: 'checkbox', value: true }],
        render: (img, v) => {
          const c = draw(img, img.naturalWidth, img.naturalHeight), x = c.getContext('2d'), fs = c.width * v.size / 100;
          x.font = `900 ${fs}px Impact, "Arial Black", system-ui, sans-serif`; x.textAlign = 'center'; x.fillStyle = '#fff'; x.strokeStyle = '#000'; x.lineWidth = fs / 8; x.lineJoin = 'round';
          const lines = (t) => { t = v.up ? t.toUpperCase() : t; const words = t.split(' '), out = []; let l = ''; for (const w of words) { const tt = l ? l + ' ' + w : w; if (x.measureText(tt).width > c.width * .92 && l) { out.push(l); l = w; } else l = tt; } if (l) out.push(l); return out; };
          lines(v.top).forEach((l, i) => { x.textBaseline = 'top'; x.strokeText(l, c.width / 2, fs * .3 + i * fs); x.fillText(l, c.width / 2, fs * .3 + i * fs); });
          const b = lines(v.bot); b.forEach((l, i) => { x.textBaseline = 'bottom'; const y = c.height - fs * .3 - (b.length - 1 - i) * fs; x.strokeText(l, c.width / 2, y); x.fillText(l, c.width / 2, y); });
          return c;
        } }) },
    { id: 'remove-background-color', name: 'Remove Solid Background', desc: 'Make a solid background colour (like white) transparent, with adjustable tolerance.', kw: 'transparent png remove white background chroma key cutout logo', accepts: ['image'],
      run: root => single(root, { suffix: '-transparent', noFormat: true, fields: [{ id: 'col', label: 'Colour to remove', type: 'color', value: '#ffffff' }, { id: 'auto', label: 'Use corner colour', type: 'checkbox', value: true }, { id: 'tol', label: 'Tolerance', type: 'range', value: 30, min: 0, max: 200 }, { id: 'soft', label: 'Soft edge', type: 'range', value: 20, min: 0, max: 100 }],
        render: (img, v) => {
          const c = draw(img, img.naturalWidth, img.naturalHeight), x = c.getContext('2d'), id = x.getImageData(0, 0, c.width, c.height), d = id.data;
          let r0, g0, b0; if (v.auto) { r0 = d[0]; g0 = d[1]; b0 = d[2]; } else { r0 = parseInt(v.col.slice(1, 3), 16); g0 = parseInt(v.col.slice(3, 5), 16); b0 = parseInt(v.col.slice(5, 7), 16); }
          for (let i = 0; i < d.length; i += 4) { const dist = Math.hypot(d[i] - r0, d[i + 1] - g0, d[i + 2] - b0); if (dist <= v.tol) d[i + 3] = 0; else if (dist < v.tol + v.soft) d[i + 3] = Math.min(d[i + 3], 255 * (dist - v.tol) / v.soft); }
          x.putImageData(id, 0, 0); return c;
        } }) },
    { id: 'image-collage', name: 'Combine Images / Collage', desc: 'Join photos side by side, stacked or in a grid with gaps and a background.', kw: 'merge join stitch grid side by side', accepts: ['image'],
      run: root => {
        let imgs = [];
        const fields = [{ id: 'lay', label: 'Layout', type: 'select', value: 'grid', options: [['grid', 'Grid'], ['h', 'Side by side'], ['v', 'Stacked']] }, { id: 'cols', label: 'Grid columns', type: 'number', value: 2, min: 1 }, { id: 'cell', label: 'Cell size px', type: 'number', value: 600 }, { id: 'gap', label: 'Gap px', type: 'number', value: 12 }, { id: 'bg', label: 'Background', type: 'color', value: '#ffffff' }, { id: 'fit', label: 'Fill cells (crop)', type: 'checkbox', value: true }];
        const s = single(root, { noImage: true, suffix: 'collage', defFormat: 'jpeg', fields, render: (_, v) => {
          if (!imgs.length) throw new Error('Add two or more images above.');
          const n = imgs.length, G = Math.max(0, v.gap || 0), S = Math.max(50, v.cell || 600);
          if (v.lay !== 'grid') { const hor = v.lay === 'h'; const sc = imgs.map(i => hor ? S / i.naturalHeight : S / i.naturalWidth); const len = imgs.reduce((a, i, k) => a + (hor ? i.naturalWidth : i.naturalHeight) * sc[k], 0) + G * (n + 1); const c = hor ? h.canvas(len, S + 2 * G) : h.canvas(S + 2 * G, len), x = c.getContext('2d'); x.fillStyle = v.bg; x.fillRect(0, 0, c.width, c.height); let p = G; imgs.forEach((i, k) => { const w = i.naturalWidth * sc[k], hh = i.naturalHeight * sc[k]; hor ? x.drawImage(i, p, G, w, hh) : x.drawImage(i, G, p, w, hh); p += (hor ? w : hh) + G; }); return c; }
          const cols = Math.max(1, Math.min(n, v.cols || 2)), rows = Math.ceil(n / cols); const c = h.canvas(cols * S + (cols + 1) * G, rows * S + (rows + 1) * G), x = c.getContext('2d'); x.fillStyle = v.bg; x.fillRect(0, 0, c.width, c.height);
          imgs.forEach((i, k) => { const X = G + (k % cols) * (S + G), Y = G + Math.floor(k / cols) * (S + G), W = i.naturalWidth, H = i.naturalHeight; if (v.fit) { const m = Math.min(W, H); x.drawImage(i, (W - m) / 2, (H - m) / 2, m, m, X, Y, S, S); } else { const sc = Math.min(S / W, S / H); x.drawImage(i, X + (S - W * sc) / 2, Y + (S - H * sc) / 2, W * sc, H * sc); } });
          return c;
        } });
        root.insertBefore(h.drop(null, { accept: 'image/*', multiple: true, label: 'Choose 2 or more images', onFiles: async fs => { imgs = await Promise.all(fs.map(f => h.img(f))); s.render(); } }), s.p);
      } },
    { id: 'image-splitter', name: 'Split Image into Grid', desc: 'Cut one image into tiles, such as a 3×3 Instagram grid or printable pieces.', kw: 'slice tiles grid instagram puzzle cut', accepts: ['image'],
      run: root => {
        let img = null, file = null;
        const p = h.panel(root, `<div class="row">${h.fieldHTML({ id: 'r', label: 'Rows', type: 'number', value: 3 })}${h.fieldHTML({ id: 'c', label: 'Columns', type: 'number', value: 3 })}${h.fieldHTML(fmtField('png', false))}<button class="btn pri" data-go disabled>Save tiles as ZIP</button></div><div class="thumbs" style="margin-top:14px"></div>`);
        const tiles = () => { const v = h.readFields(p, [{ id: 'r', type: 'number' }, { id: 'c', type: 'number' }]); const R = Math.max(1, Math.min(20, v.r | 0)), C = Math.max(1, Math.min(20, v.c | 0)); const tw = img.naturalWidth / C, th = img.naturalHeight / R; const out = []; for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const cv = h.canvas(tw, th); cv.getContext('2d').drawImage(img, c * tw, r * th, tw, th, 0, 0, cv.width, cv.height); out.push({ cv, r, c, C }); } return out; };
        const render = () => { if (!img) return; const t = tiles(); const g = h.$('.thumbs', p); g.innerHTML = ''; g.style.gridTemplateColumns = `repeat(${t[0].C},minmax(0,1fr))`; t.forEach(x => { const f = document.createElement('figure'); f.appendChild(x.cv); f.insertAdjacentHTML('beforeend', `${x.r + 1}-${x.c + 1}`); g.appendChild(f); }); h.$('[data-go]', p).disabled = false; };
        p.addEventListener('input', h.debounce(render, 100));
        root.insertBefore(h.drop(null, { accept: 'image/*', onFiles: async ([f]) => { file = f; img = await h.img(f); render(); } }), p);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { const [mime, ext] = FMT[h.$('#f-format', p).value]; const t = tiles(); await h.saveZip(await Promise.all(t.map(async x => ({ name: `${h.base(file.name)}-r${x.r + 1}-c${x.c + 1}.${ext}`, data: await h.toBlob(x.cv, mime) }))), h.base(file.name) + '-tiles.zip'); });
      } },
    { id: 'svg-to-png', name: 'SVG to PNG', desc: 'Render an SVG file or pasted SVG code to a sharp PNG at any scale.', kw: 'vector rasterize export convert', accepts: ['image'],
      run: root => {
        let svgText = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" rx="24" fill="#6fd6c2"/><circle cx="60" cy="60" r="28" fill="#0f1013"/></svg>';
        const s = single(root, { noImage: true, suffix: 'svg', fields: [{ id: 'code', label: 'SVG code', type: 'textarea', value: svgText, rows: 6 }, { id: 'w', label: 'Output width px', type: 'number', value: 1024 }, { id: 'bg', label: 'Background', type: 'color', value: '#ffffff' }, { id: 'tr', label: 'Transparent', type: 'checkbox', value: true }],
          render: async (_, v) => {
            let code = v.code.trim(); if (!/xmlns=/.test(code)) code = code.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
            const img = await h.img(new Blob([code], { type: 'image/svg+xml' })); const W = img.naturalWidth || 300, H = img.naturalHeight || 150; const w = Math.max(1, Math.min(8192, v.w || W));
            const c = h.canvas(w, w * H / W), x = c.getContext('2d'); if (!v.tr) { x.fillStyle = v.bg; x.fillRect(0, 0, c.width, c.height); } x.drawImage(img, 0, 0, c.width, c.height); return c;
          } });
        root.insertBefore(h.drop(null, { accept: '.svg,image/svg+xml', label: 'Open an SVG file (or paste code below)', onFiles: async ([f]) => { h.$('#f-code', s.p).value = await h.fileText(f); s.render(); } }), s.p);
      } },
    { id: 'image-to-ascii', name: 'Image to ASCII Art', desc: 'Turn a picture into text art made of characters.', kw: 'text art characters', accepts: ['image'],
      run: root => {
        let img = null; const p = h.panel(root, `<div class="row">${h.fieldHTML({ id: 'w', label: 'Width (characters)', type: 'range', value: 90, min: 20, max: 200 })}${h.fieldHTML({ id: 'set', label: 'Characters', type: 'select', value: 'std', options: [['std', 'Standard'], ['blk', 'Blocks'], ['min', 'Minimal']] })}${h.fieldHTML({ id: 'inv', label: 'Invert', type: 'checkbox' })}<button class="btn" data-c>Copy</button></div><pre class="out" style="font-size:8px;line-height:1;margin-top:12px;max-height:none"></pre>`);
        const sets = { std: ' .:-=+*#%@', blk: ' ░▒▓█', min: ' .oO@' };
        const render = () => { if (!img) return; const v = h.readFields(p, [{ id: 'w', type: 'range' }, { id: 'set', type: 'select' }, { id: 'inv', type: 'checkbox' }]); const cs = sets[v.set], W = v.w, H = Math.round(W * img.naturalHeight / img.naturalWidth / 2); const c = draw(img, W, H), d = c.getContext('2d').getImageData(0, 0, W, H).data; let s = ''; for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; let l = (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11) / 255; if (d[i + 3] < 50) l = 1; if (!v.inv) l = 1 - l; s += cs[Math.min(cs.length - 1, l * cs.length | 0)]; } s += '\n'; } h.$('pre', p).textContent = s; };
        p.addEventListener('input', render); h.$('[data-c]', p).onclick = () => h.copy(h.$('pre', p).textContent);
        root.insertBefore(h.drop(null, { accept: 'image/*', onFiles: async ([f]) => { img = await h.img(f); render(); } }), p);
      } },
    { id: 'placeholder-image', name: 'Placeholder Image Generator', desc: 'Make blank images of any size with a label, for mockups and layouts.', kw: 'dummy image mockup size test',
      run: root => single(root, { noImage: true, suffix: 'placeholder', fields: [{ id: 'w', label: 'Width', type: 'number', value: 1200 }, { id: 'h', label: 'Height', type: 'number', value: 630 }, { id: 'bg', label: 'Background', type: 'color', value: '#2a2f38' }, { id: 'fg', label: 'Text colour', type: 'color', value: '#aab0bb' }, { id: 't', label: 'Label (blank = size)', value: '' }],
        render: (_, v) => { const W = Math.max(1, Math.min(8000, v.w | 0)), H = Math.max(1, Math.min(8000, v.h | 0)); const c = h.canvas(W, H), x = c.getContext('2d'); x.fillStyle = v.bg; x.fillRect(0, 0, W, H); x.strokeStyle = v.fg; x.globalAlpha = .25; x.lineWidth = Math.max(1, W / 400); x.beginPath(); x.moveTo(0, 0); x.lineTo(W, H); x.moveTo(W, 0); x.lineTo(0, H); x.stroke(); x.globalAlpha = 1; const t = v.t || `${W} × ${H}`; let fs = Math.min(W, H) / 6; x.font = `700 ${fs}px system-ui,sans-serif`; while (x.measureText(t).width > W * .85 && fs > 6) { fs *= .9; x.font = `700 ${fs}px system-ui,sans-serif`; } x.fillStyle = v.bg; const tw = x.measureText(t).width; x.fillRect((W - tw) / 2 - fs / 3, H / 2 - fs * .7, tw + fs * .66, fs * 1.4); x.fillStyle = v.fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, W / 2, H / 2); return c; } }) },
    { id: 'image-to-grayscale-sketch', name: 'Photo to Sketch', desc: 'Turn a photo into a pencil-style line drawing.', kw: 'drawing pencil outline edges cartoon', accepts: ['image'],
      run: root => single(root, { suffix: '-sketch', fields: [{ id: 'k', label: 'Detail', type: 'range', value: 6, min: 1, max: 20 }, { id: 'dk', label: 'Darkness', type: 'range', value: 100, min: 50, max: 250 }],
        render: (img, v) => { const W = img.naturalWidth, H = img.naturalHeight; const g = h.canvas(W, H), gx = g.getContext('2d'); gx.filter = 'grayscale(1)'; gx.drawImage(img, 0, 0); const bl = h.canvas(W, H), bx = bl.getContext('2d'); bx.filter = `grayscale(1) invert(1) blur(${v.k}px)`; bx.drawImage(img, 0, 0); const a = gx.getImageData(0, 0, W, H), b = bx.getImageData(0, 0, W, H).data, d = a.data; for (let i = 0; i < d.length; i += 4) { const base = d[i], top = b[i]; let r = top >= 255 ? 255 : Math.min(255, base * 255 / (255 - top)); r = 255 - (255 - r) * v.dk / 100; d[i] = d[i + 1] = d[i + 2] = Math.max(0, r); } gx.putImageData(a, 0, 0); return g; } }) },
    { id: 'image-compare', name: 'Compare Two Images', desc: 'Slide between two images to spot differences, or highlight changed pixels.', kw: 'difference before after diff', accepts: ['image'],
      run: root => {
        let A = null, B = null;
        const p = h.panel(root, `<div class="row">${h.fieldHTML({ id: 'mode', label: 'Mode', type: 'select', value: 'slide', options: [['slide', 'Slider'], ['diff', 'Highlight differences']] })}${h.fieldHTML({ id: 'pos', label: 'Slider', type: 'range', value: 50 })}</div><div data-pv style="margin-top:12px" class="muted">Add a first and a second image.</div>`);
        const render = () => { if (!A || !B) return; const v = h.readFields(p, [{ id: 'mode', type: 'select' }, { id: 'pos', type: 'range' }]); const W = A.naturalWidth, H = A.naturalHeight; const c = h.canvas(W, H), x = c.getContext('2d'); if (v.mode === 'slide') { x.drawImage(B, 0, 0, W, H); x.save(); x.beginPath(); x.rect(0, 0, W * v.pos / 100, H); x.clip(); x.drawImage(A, 0, 0); x.restore(); x.fillStyle = '#6fd6c2'; x.fillRect(W * v.pos / 100 - 2, 0, 4, H); } else { x.drawImage(A, 0, 0); const a = x.getImageData(0, 0, W, H); const b2 = draw(B, W, H).getContext('2d').getImageData(0, 0, W, H).data; let n = 0; for (let i = 0; i < a.data.length; i += 4) { const dd = Math.abs(a.data[i] - b2[i]) + Math.abs(a.data[i + 1] - b2[i + 1]) + Math.abs(a.data[i + 2] - b2[i + 2]); if (dd > 30) { a.data[i] = 255; a.data[i + 1] = 40; a.data[i + 2] = 80; n++; } else { const g = (a.data[i] + a.data[i + 1] + a.data[i + 2]) / 3 * .4; a.data[i] = a.data[i + 1] = a.data[i + 2] = g; } } x.putImageData(a, 0, 0); } c.className = 'preview'; const pv = h.$('[data-pv]', p); pv.innerHTML = ''; pv.appendChild(c); };
        p.addEventListener('input', render);
        const two = h.div('', 'cols'); two.appendChild(h.drop(null, { accept: 'image/*', label: 'First image', onFiles: async ([f]) => { A = await h.img(f); render(); } })); two.appendChild(h.drop(null, { accept: 'image/*', label: 'Second image', onFiles: async ([f]) => { B = await h.img(f); render(); } }));
        two.querySelectorAll('.dropzone').forEach(d => { d.style.minHeight = '110px'; d.style.marginBottom = '0'; d.style.padding = '18px'; });
        root.insertBefore(two, p);
      } }
  ]);
})();
