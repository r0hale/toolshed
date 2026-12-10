(function () {
  const h = T.h, esc = h.esc;
  // ---------- Open Packaging (docx / pptx / xlsx) helpers ----------
  const NS = {
    r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
    rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
    ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
    w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
    a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
    p14: 'http://schemas.microsoft.com/office/powerpoint/2010/main',
    w14: 'http://schemas.microsoft.com/office/word/2010/wordml',
    mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
    xmlns: 'http://www.w3.org/2000/xmlns/'
  };
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const MIME = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const X = s => { const d = new DOMParser().parseFromString(s, 'application/xml'); if (d.getElementsByTagName('parsererror').length) throw new Error('This file looks damaged (an XML part could not be read).'); return d; };
  const S = d => { const s = new XMLSerializer().serializeToString(d); return s.startsWith('<?xml') ? s : DECL + s; };
  const dirOf = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
  const relsPath = p => p === '' ? '_rels/.rels' : dirOf(p) + '_rels/' + p.slice(p.lastIndexOf('/') + 1) + '.rels';
  const resolve = (part, target) => { let t = target; try { t = decodeURIComponent(t); } catch (e) { } if (t.startsWith('/')) return t.slice(1); const out = []; for (const s of (dirOf(part) + t).split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); } return out.join('/'); };
  const relative = (from, to) => { const f = from.split('/').slice(0, -1), t = to.split('/'); let i = 0; while (i < f.length && i < t.length - 1 && f[i] === t[i]) i++; return '../'.repeat(f.length - i) + t.slice(i).join('/'); };
  const kids = (el, name, ns) => [...el.children].filter(c => (name === '*' || c.localName === name) && (!ns || c.namespaceURI === ns));
  const kid = (el, name, ns) => kids(el, name, ns)[0] || null;
  const all = (el, name, ns) => [...el.getElementsByTagNameNS(ns || '*', name)];
  const wv = (el, name) => el.getAttributeNS(NS.w, name) ?? el.getAttribute('w:' + name);
  const kindOf = name => { const e = h.ext(name); return /^doc[xm]$|^dot[xm]$/.test(e) ? 'docx' : /^ppt[xm]$|^pot[xm]$|^pps[xm]$/.test(e) ? 'pptx' : /^xls[xm]$|^xlt[xm]$/.test(e) ? 'xlsx' : ''; };
  const OLD = { doc: 'Word 97-2003 (.doc)', ppt: 'PowerPoint 97-2003 (.ppt)', xls: 'Excel 97-2003 (.xls)' };

  class Pkg {
    static async open(file) {
      const e = h.ext(file.name);
      if (OLD[e]) throw new Error(`${file.name} is an older ${OLD[e]} file. Open it in Office, Google Docs or LibreOffice and save it as .${e}x first.`);
      await h.lib('jszip'); let z;
      try { z = await JSZip.loadAsync(await h.fileBuf(file)); } catch (err) { throw new Error(`${file.name} isn’t a valid Office file, or it’s password-protected.`); }
      if (!z.file('[Content_Types].xml')) throw new Error(`${file.name} isn’t a Word, PowerPoint or Excel file.`);
      const p = new Pkg(z, file.name); p.ct = await p.get('[Content_Types].xml'); return p;
    }
    constructor(z, name) { this.z = z; this.name = name; this.xml = new Map(); }
    has(p) { return !!this.z.file(p) || this.xml.has(p); }
    async get(p) { if (!this.xml.has(p)) { const f = this.z.file(p); if (!f) return null; this.xml.set(p, X(await f.async('string'))); } return this.xml.get(p); }
    set(p, d) { this.xml.set(p, d); if (!this.z.file(p)) this.z.file(p, ''); }
    async rels(p) { const rp = relsPath(p); let d = await this.get(rp); if (!d) { d = X(`${DECL}<Relationships xmlns="${NS.rel}"/>`); this.xml.set(rp, d); } return d; }
    async relList(p) { const d = await this.rels(p); return [...d.documentElement.children].map(e => { const ext = e.getAttribute('TargetMode') === 'External', t = e.getAttribute('Target') || ''; return { el: e, id: e.getAttribute('Id'), type: e.getAttribute('Type') || '', target: t, ext, path: ext ? null : resolve(p, t) }; }); }
    async relOf(p, type) { return (await this.relList(p)).find(r => r.type.endsWith('/' + type)); }
    async addRel(p, type, target, external) {
      const d = await this.rels(p), ids = new Set([...d.documentElement.children].map(e => e.getAttribute('Id'))); let n = ids.size + 1; while (ids.has('rId' + n)) n++;
      const e = d.createElementNS(NS.rel, 'Relationship'); e.setAttribute('Id', 'rId' + n); e.setAttribute('Type', type.includes('/') ? type : REL + type); e.setAttribute('Target', external ? target : relative(p, target)); if (external) e.setAttribute('TargetMode', 'External'); d.documentElement.appendChild(e); return 'rId' + n;
    }
    async main() { const r = await this.relOf('', 'officeDocument'); if (!r) throw new Error(`${this.name}: can’t find the main document inside this file.`); return r.path; }
    typeOf(p) {
      const els = [...this.ct.documentElement.children], o = els.find(e => e.localName === 'Override' && e.getAttribute('PartName').replace(/^\//, '') === p); if (o) return o.getAttribute('ContentType');
      const ext = p.split('.').pop().toLowerCase(), d = els.find(e => e.localName === 'Default' && e.getAttribute('Extension').toLowerCase() === ext); return d ? d.getAttribute('ContentType') : null;
    }
    setType(p, type) {
      if (!type) return; const root = this.ct.documentElement, ext = p.split('.').pop().toLowerCase();
      const def = [...root.children].find(e => e.localName === 'Default' && e.getAttribute('Extension').toLowerCase() === ext);
      this.removeType(p);
      if (def && def.getAttribute('ContentType') === type) return;
      const e = this.ct.createElementNS(NS.ct, def || ext === 'xml' || ext === 'rels' ? 'Override' : 'Default');
      if (e.localName === 'Default') { e.setAttribute('Extension', ext); e.setAttribute('ContentType', type); root.insertBefore(e, root.firstChild); }
      else { e.setAttribute('PartName', '/' + p); e.setAttribute('ContentType', type); root.appendChild(e); }
    }
    removeType(p) { [...this.ct.documentElement.children].filter(e => e.localName === 'Override' && e.getAttribute('PartName').replace(/^\//, '') === p).forEach(e => e.remove()); }
    remove(p) { this.z.remove(p); this.xml.delete(p); this.removeType(p); const rp = relsPath(p); this.z.remove(rp); this.xml.delete(rp); }
    uniquePath(p) { if (!this.has(p)) return p; const m = p.match(/^(.*?)(\d*)(\.[^./]+)$/), stem = m ? m[1] : p, ext = m ? m[3] : ''; let n = 1; while (this.has(stem + n + ext)) n++; return stem + n + ext; }
    files() { return Object.keys(this.z.files).filter(p => !this.z.files[p].dir); }
    async gc() { // delete parts nothing points to any more
      const seen = new Set(); const walk = async p => { for (const r of await this.relList(p)) if (!r.ext && r.path && !seen.has(r.path) && this.has(r.path)) { seen.add(r.path); await walk(r.path); } };
      await walk(''); for (const p of this.files()) if (p !== '[Content_Types].xml' && !p.endsWith('.rels') && !seen.has(p)) this.remove(p);
      for (const p of this.files()) if (p.endsWith('.rels') && p !== '_rels/.rels') { const src = p.replace(/_rels\/([^/]+)\.rels$/, '$1'); if (!this.has(src)) { this.z.remove(p); this.xml.delete(p); } }
    }
    async blob(kind) {
      for (const [p, d] of this.xml) { if (p.endsWith('.rels') && !d.documentElement.children.length && p !== '_rels/.rels') { if (this.z.file(p)) this.z.remove(p); continue; } this.z.file(p, S(d)); }
      return this.z.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 }, mimeType: MIME[kind] || 'application/zip' });
    }
  }
  // copy a part (and everything it points to) from one package into another, renaming to avoid clashes
  async function copyPart(src, sp, dst, map, skip) {
    if (map.has(sp)) return map.get(sp);
    const f = src.z.file(sp); if (!f && !src.xml.has(sp)) return null;
    const np = dst.uniquePath(sp); map.set(sp, np);
    dst.z.file(np, src.xml.has(sp) ? S(src.xml.get(sp)) : await f.async('uint8array'));
    dst.setType(np, src.typeOf(sp));
    const rl = await src.relList(sp);
    if (rl.length) {
      const d = X(S(await src.rels(sp)));
      for (const e of [...d.documentElement.children]) {
        if (e.getAttribute('TargetMode') === 'External') continue;
        if (skip && skip(e.getAttribute('Type') || '')) { e.remove(); continue; }
        const tp = resolve(sp, e.getAttribute('Target') || ''); if (!src.has(tp)) continue;
        const nt = await copyPart(src, tp, dst, map, skip); if (nt) e.setAttribute('Target', relative(np, nt));
      }
      dst.xml.set(relsPath(np), d);
    }
    return np;
  }
  const guid = () => '{' + crypto.randomUUID().toUpperCase() + '}';
  const hex8 = () => h.hex(crypto.getRandomValues(new Uint8Array(4))).toUpperCase();
  const outName = (files, suffix, ext) => (files.length === 1 ? h.base(files[0].name) + '-' + suffix : suffix) + '.' + ext;

  // ---------- reusable "list of files" UI ----------
  function fileQueue(root, o) {
    let files = [];
    const p = h.panel(root, `<div class="files"></div><div class="row" style="margin-top:12px">${(o.fields || []).map(h.fieldHTML).join('')}</div><div class="row" style="margin-top:12px"><button class="btn pri" data-go disabled>${esc(o.button)}</button><span class="muted" data-i></span></div><div data-extra></div>`);
    const list = () => { const L = h.$('.files', p); L.innerHTML = files.length ? '' : `<div class="muted">${esc(o.empty)}</div>`; files.forEach((f, i) => { const r = h.div(`<span>${i + 1}. ${esc(f.name)}${i === 0 && o.firstNote ? ` <span class="muted">(${esc(o.firstNote)})</span>` : ''}</span><span class="muted">${h.bytes(f.size)}</span>`, 'file'); r.appendChild(h.btn('↑', () => { if (i) { [files[i - 1], files[i]] = [files[i], files[i - 1]]; list(); } })); r.appendChild(h.btn('↓', () => { if (i < files.length - 1) { [files[i + 1], files[i]] = [files[i], files[i + 1]]; list(); } })); r.appendChild(h.btn('Remove', () => { files.splice(i, 1); list(); })); L.appendChild(r); }); h.$('[data-go]', p).disabled = files.length < (o.min || 2); };
    root.insertBefore(h.drop(null, { accept: o.accept, multiple: true, label: o.label, onFiles: fs => { const bad = fs.filter(f => o.check && !o.check(f)); if (bad.length) h.toast(bad.map(f => OLD[h.ext(f.name)] ? `${f.name} is an older ${OLD[h.ext(f.name)]} file. Save it as .${h.ext(f.name)}x in Office, Google Docs or LibreOffice first.` : `Skipped ${f.name}: ${o.badMsg}`).join(' ')); files.push(...fs.filter(f => !o.check || o.check(f))); list(); } }), p);
    h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { h.$('[data-i]', p).textContent = ''; await o.go(files, h.readFields(p, o.fields || []), p, msg => h.$('[data-i]', p).textContent = msg); });
    list(); return p;
  }
  // single-file tool shell
  function oneFile(root, o) {
    let file = null;
    const p = h.panel(root, `<div class="muted" data-info>${esc(o.empty || 'Add a file to begin.')}</div><div data-body style="margin-top:12px"></div>`);
    root.insertBefore(h.drop(null, { accept: o.accept, label: o.label, onFiles: async ([f]) => { file = f; h.$('[data-info]', p).innerHTML = `<b>${esc(f.name)}</b> · ${h.bytes(f.size)}`; const body = h.$('[data-body]', p); body.innerHTML = '<p class="muted">Reading…</p>'; try { await o.load(f, body, p); } catch (e) { console.error(e); body.innerHTML = `<p class="err">${esc(e.message || e)}</p>`; } } }), p);
    return p;
  }
  const ACC = { docx: '.docx,.docm,.dotx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: '.pptx,.pptm,.potx,.ppsx,application/vnd.openxmlformats-officedocument.presentationml.presentation', xlsx: '.xlsx,.xlsm,.xltx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv' };
  ACC.any = [ACC.docx, ACC.pptx, ACC.xlsx.replace(',.csv', '').replace(',text/csv', '')].join(',');

  // ---------- PowerPoint ----------
  async function deck(pkg) {
    const pres = await pkg.main(), pd = await pkg.get(pres), rl = await pkg.relList(pres), byId = Object.fromEntries(rl.map(r => [r.id, r]));
    const P = pd.documentElement, sz = kid(P, 'sldSz', NS.p);
    const slides = all(P, 'sldId', NS.p).map(e => ({ el: e, id: +e.getAttribute('id'), rid: e.getAttributeNS(NS.r, 'id'), path: byId[e.getAttributeNS(NS.r, 'id')]?.path })).filter(s => s.path);
    return { pres, pd, P, slides, size: sz ? [+sz.getAttribute('cx'), +sz.getAttribute('cy')] : null, rels: rl };
  }
  const paraText = p => all(p, 't', NS.a).map(t => t.textContent).join('');
  async function slideText(pkg, path) {
    const d = await pkg.get(path); if (!d) return { title: '', lines: [], notes: [], hidden: false };
    let title = ''; const lines = [];
    for (const sp of all(d, 'sp', NS.p)) {
      const ph = all(sp, 'ph', NS.p)[0], type = ph?.getAttribute('type') || '';
      const paras = all(sp, 'p', NS.a).map(paraText).filter(s => s.trim());
      if (!title && /title|ctrTitle/i.test(type) && paras.length) title = paras.join(' ');
      else lines.push(...paras);
    }
    for (const gf of all(d, 'tbl', NS.a)) for (const tr of all(gf, 'tr', NS.a)) lines.push(all(tr, 'tc', NS.a).map(tc => all(tc, 'p', NS.a).map(paraText).join(' ')).join(' | '));
    const notes = []; const nr = await pkg.relOf(path, 'notesSlide');
    if (nr) { const nd = await pkg.get(nr.path); if (nd) for (const sp of all(nd, 'sp', NS.p)) { const t = all(sp, 'ph', NS.p)[0]?.getAttribute('type'); if (t === 'body' || !t) notes.push(...all(sp, 'p', NS.a).map(paraText).filter(s => s.trim())); } }
    return { title, lines: [...new Set(lines)], notes, hidden: d.documentElement.getAttribute('show') === '0' };
  }
  const skipOnCopy = t => /\/(notesSlide|comments|commentAuthors)$/.test(t) || /relationships\/comments$/.test(t);
  async function mergeDecks(files, sections, progress) {
    const base = await Pkg.open(files[0]), B = await deck(base); const { P, pd } = B; const warn = [];
    let mList = kid(P, 'sldMasterIdLst', NS.p), sList = kid(P, 'sldIdLst', NS.p);
    if (!sList) { sList = pd.createElementNS(NS.p, 'p:sldIdLst'); const after = ['handoutMasterIdLst', 'notesMasterIdLst', 'sldMasterIdLst'].map(n => kid(P, n, NS.p)).find(Boolean); P.insertBefore(sList, after ? after.nextSibling : P.firstChild); }
    let big = 2147483647, small = Math.max(255, ...B.slides.map(s => s.id));
    for (const e of all(P, 'sldMasterId', NS.p)) big = Math.max(big, +e.getAttribute('id'));
    for (const r of B.rels.filter(r => r.type.endsWith('/slideMaster'))) { const md = await base.get(r.path); if (md) for (const e of all(md, 'sldLayoutId', NS.p)) big = Math.max(big, +e.getAttribute('id')); }
    let secLst = all(P, 'sectionLst', NS.p14)[0];
    if (!secLst && sections) { // create sections so each source deck keeps its own section
      let ext = kid(P, 'extLst', NS.p); if (!ext) { ext = pd.createElementNS(NS.p, 'p:extLst'); P.appendChild(ext); }
      const e = pd.createElementNS(NS.p, 'p:ext'); e.setAttribute('uri', '{521415D9-36F7-43E2-AB2F-B90AF26B5E84}'); secLst = pd.createElementNS(NS.p14, 'p14:sectionLst'); e.appendChild(secLst); ext.insertBefore(e, ext.firstChild);
      const s0 = addSection(pd, secLst, h.base(files[0].name)); B.slides.forEach(s => addSldToSec(pd, s0, s.id));
    }
    let total = B.slides.length;
    for (let i = 1; i < files.length; i++) {
      progress(`Adding ${files[i].name}…`);
      const src = await Pkg.open(files[i]), D = await deck(src), map = new Map(), ids = [];
      if (B.size && D.size && (B.size[0] !== D.size[0] || B.size[1] !== D.size[1])) warn.push(`${files[i].name} uses a different slide size (${(D.size[0] / D.size[1]).toFixed(2)}:1 vs ${(B.size[0] / B.size[1]).toFixed(2)}:1), so its slides may look stretched or cropped.`);
      for (const s of D.slides) { const np = await copyPart(src, s.path, base, map, skipOnCopy); const rid = await base.addRel(B.pres, 'slide', np); const e = pd.createElementNS(NS.p, 'p:sldId'); e.setAttribute('id', String(++small)); e.setAttributeNS(NS.r, 'r:id', rid); sList.appendChild(e); ids.push(small); }
      for (const [, np] of map) if ((base.typeOf(np) || '').endsWith('slideMaster+xml')) {
        if (!mList) { mList = pd.createElementNS(NS.p, 'p:sldMasterIdLst'); P.insertBefore(mList, P.firstChild); }
        const rid = await base.addRel(B.pres, 'slideMaster', np); const e = pd.createElementNS(NS.p, 'p:sldMasterId'); e.setAttribute('id', String(++big)); e.setAttributeNS(NS.r, 'r:id', rid); mList.appendChild(e);
        const md = await base.get(np); for (const l of all(md, 'sldLayoutId', NS.p)) l.setAttribute('id', String(++big));
      }
      if (secLst) { const sec = addSection(pd, secLst, h.base(files[i].name)); ids.forEach(id => addSldToSec(pd, sec, id)); }
      total += D.slides.length;
    }
    return { blob: await base.blob('pptx'), total, warn };
  }
  const addSection = (d, lst, name) => { const s = d.createElementNS(NS.p14, 'p14:section'); s.setAttribute('name', name.slice(0, 60)); s.setAttribute('id', guid()); s.appendChild(d.createElementNS(NS.p14, 'p14:sldIdLst')); lst.appendChild(s); return s; };
  const addSldToSec = (d, sec, id) => { const e = d.createElementNS(NS.p14, 'p14:sldId'); e.setAttribute('id', String(id)); kid(sec, 'sldIdLst', NS.p14).appendChild(e); };
  // keep only some slides (in the given order); others are deleted with their notes and unused media
  async function keepSlides(file, order) {
    const pkg = await Pkg.open(file), D = await deck(pkg), list = kid(D.P, 'sldIdLst', NS.p);
    const keep = order.map(i => D.slides[i]), keepIds = new Set(keep.map(s => s.id));
    D.slides.forEach(s => s.el.remove()); keep.forEach(s => list.appendChild(s.el));
    for (const s of D.slides) if (!keepIds.has(s.id)) { const r = D.rels.find(r => r.id === s.rid); if (r) r.el.remove(); }
    const sec = all(D.P, 'sectionLst', NS.p14)[0];
    if (sec) {
      const inSecOrder = all(sec, 'sldId', NS.p14).map(e => +e.getAttribute('id')).filter(id => keepIds.has(id));
      if (inSecOrder.join() !== keep.map(s => s.id).join()) sec.parentNode.remove(); // order changed: drop sections rather than contradict them
      else all(sec, 'sldId', NS.p14).forEach(e => { if (!keepIds.has(+e.getAttribute('id'))) e.remove(); });
    }
    // custom shows that mention deleted slides
    for (const cs of all(D.P, 'custShow', NS.p)) all(cs, 'sld', NS.p).forEach(e => { const r = D.rels.find(r => r.id === e.getAttributeNS(NS.r, 'id')); if (!r || !keep.some(s => s.path === r.path)) e.remove(); });
    await pkg.gc();
    return pkg.blob('pptx');
  }

  // ---------- Word ----------
  async function docInfo(pkg) {
    const path = await pkg.main(), d = await pkg.get(path), body = all(d, 'body', NS.w)[0];
    if (!body) throw new Error(`${pkg.name} doesn’t look like a Word document.`);
    return { path, d, body };
  }
  async function mergeDocs(files, opt, progress) {
    const base = await Pkg.open(files[0]), B = await docInfo(base), bd = B.d, root = bd.documentElement;
    const finalSect = kids(B.body, 'sectPr', NS.w).pop() || null;
    const stylesRel = await base.relOf(B.path, 'styles'), bs = stylesRel ? await base.get(stylesRel.path) : null;
    const styleIds = new Set(bs ? all(bs, 'style', NS.w).map(s => wv(s, 'styleId')) : []);
    let numPath = (await base.relOf(B.path, 'numbering'))?.path || null;
    let maxBm = 0, maxPr = 0; const bmNames = new Set();
    for (const e of all(bd, 'bookmarkStart', NS.w)) { maxBm = Math.max(maxBm, +wv(e, 'id') || 0); bmNames.add(wv(e, 'name')); }
    for (const e of all(bd, 'docPr')) maxPr = Math.max(maxPr, +e.getAttribute('id') || 0);
    for (let i = 1; i < files.length; i++) {
      progress(`Adding ${files[i].name}…`);
      const src = await Pkg.open(files[i]), D = await docInfo(src), sr = D.d.documentElement;
      // bring over namespace declarations and "ignorable" prefixes so newer Word features stay valid
      for (const a of [...sr.attributes]) if (a.name.startsWith('xmlns:') && !root.hasAttribute(a.name)) root.setAttributeNS(NS.xmlns, a.name, a.value);
      const ign = sr.getAttributeNS(NS.mc, 'Ignorable'); if (ign) { const cur = new Set((root.getAttributeNS(NS.mc, 'Ignorable') || '').split(/\s+/).filter(Boolean)); ign.split(/\s+/).forEach(x => x && root.hasAttribute('xmlns:' + x) && cur.add(x)); if (cur.size) root.setAttributeNS(NS.mc, 'mc:Ignorable', [...cur].join(' ')); }
      const nodes = kids(D.body, '*').filter(n => !(n.localName === 'sectPr' && n.namespaceURI === NS.w)).map(n => bd.importNode(n, true));
      const wrap = bd.createElementNS(NS.w, 'w:body'); nodes.forEach(n => wrap.appendChild(n));
      // relationships (images, links, charts, embedded objects)
      const srels = Object.fromEntries((await src.relList(D.path)).map(r => [r.id, r])), ridMap = {}, map = new Map();
      for (const el of [wrap, ...wrap.getElementsByTagName('*')]) for (const a of [...el.attributes]) {
        if (a.namespaceURI !== NS.r) continue; const old = a.value, r = srels[old]; if (!r) continue;
        if (!(old in ridMap)) ridMap[old] = r.ext ? await base.addRel(B.path, r.type, r.target, true) : await base.addRel(B.path, r.type, await copyPart(src, r.path, base, map, t => /\/(comments)$/.test(t)));
        el.setAttributeNS(NS.r, a.name, ridMap[old]);
      }
      // comments are dropped from added documents; paragraph ids would clash
      for (const n of ['commentRangeStart', 'commentRangeEnd', 'commentReference']) all(wrap, n, NS.w).forEach(e => e.remove());
      for (const el of wrap.getElementsByTagName('*')) { el.removeAttributeNS(NS.w14, 'paraId'); el.removeAttributeNS(NS.w14, 'textId'); }
      const bmOff = maxBm + 1; for (const e of [...all(wrap, 'bookmarkStart', NS.w), ...all(wrap, 'bookmarkEnd', NS.w)]) { const v = +wv(e, 'id'); e.setAttributeNS(NS.w, 'w:id', String(v + bmOff)); maxBm = Math.max(maxBm, v + bmOff); if (e.localName === 'bookmarkStart') { let n = wv(e, 'name'); if (n === '_GoBack') { e.setAttributeNS(NS.w, 'w:name', '_GoBack' + i); n = '_GoBack' + i; } while (bmNames.has(n)) n += '_' + i; e.setAttributeNS(NS.w, 'w:name', n); bmNames.add(n); } }
      for (const e of all(wrap, 'docPr')) e.setAttribute('id', String(++maxPr));
      // footnotes & endnotes
      for (const k of ['footnote', 'endnote']) {
        const refs = all(wrap, k + 'Reference', NS.w); if (!refs.length) continue;
        const sRel = await src.relOf(D.path, k + 's'); if (!sRel) continue; const sDoc = await src.get(sRel.path);
        const bRel = await base.relOf(B.path, k + 's');
        if (!bRel) { const np = await copyPart(src, sRel.path, base, map); await base.addRel(B.path, k + 's', np); continue; }
        const bDoc = await base.get(bRel.path); let max = Math.max(0, ...all(bDoc, k, NS.w).map(e => +wv(e, 'id') || 0)); const idMap = {};
        for (const ref of refs) { const old = wv(ref, 'id'); if (!(old in idMap)) { const f = all(sDoc, k, NS.w).find(e => wv(e, 'id') === old); if (!f) continue; const c = bDoc.importNode(f, true); idMap[old] = String(++max); c.setAttributeNS(NS.w, 'w:id', idMap[old]); bDoc.documentElement.appendChild(c); } ref.setAttributeNS(NS.w, 'w:id', idMap[old]); }
      }
      // lists that get their numbering from a paragraph style: pin the numbering on the paragraph so it restarts in the merged file
      { const sStRel = await src.relOf(D.path, 'styles'), sst = sStRel ? await src.get(sStRel.path) : null;
        if (sst) { const sNum = {}, sBase = {}; for (const st of all(sst, 'style', NS.w)) { const id = wv(st, 'styleId'), pp = kid(st, 'pPr', NS.w), np = pp && kid(pp, 'numPr', NS.w), bo = kid(st, 'basedOn', NS.w); if (np && kid(np, 'numId', NS.w)) sNum[id] = np; if (bo) sBase[id] = wv(bo, 'val'); }
          const find = id => { for (let k = 0; id && k < 10; k++, id = sBase[id]) if (sNum[id]) return sNum[id]; return null; };
          const BEFORE = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl'];
          for (const para of all(wrap, 'p', NS.w)) { const pp = kid(para, 'pPr', NS.w); if (!pp || kid(pp, 'numPr', NS.w)) continue; const ps = kid(pp, 'pStyle', NS.w); const snp = ps && find(wv(ps, 'val')); if (!snp) continue;
            const np = bd.createElementNS(NS.w, 'w:numPr'), il = bd.createElementNS(NS.w, 'w:ilvl'), ni = bd.createElementNS(NS.w, 'w:numId'); il.setAttributeNS(NS.w, 'w:val', kid(snp, 'ilvl', NS.w) ? wv(kid(snp, 'ilvl', NS.w), 'val') : '0'); ni.setAttributeNS(NS.w, 'w:val', wv(kid(snp, 'numId', NS.w), 'val')); np.appendChild(il); np.appendChild(ni);
            pp.insertBefore(np, [...pp.children].find(c => !BEFORE.includes(c.localName)) || null); } } }
      // styles that the base document lacks
      const copied = []; const sStylesRel = await src.relOf(D.path, 'styles'), ss = sStylesRel ? await src.get(sStylesRel.path) : null;
      if (bs && ss) {
        const srcStyles = Object.fromEntries(all(ss, 'style', NS.w).map(s => [wv(s, 'styleId'), s]));
        const copyStyle = id => { if (!id || styleIds.has(id) || !srcStyles[id]) return; const c = bs.importNode(srcStyles[id], true); bs.documentElement.appendChild(c); styleIds.add(id); copied.push(c); for (const n of ['basedOn', 'link', 'next']) { const e = kid(c, n, NS.w); if (e) copyStyle(wv(e, 'val')); } };
        for (const n of ['pStyle', 'rStyle', 'tblStyle']) for (const e of all(wrap, n, NS.w)) copyStyle(wv(e, 'val'));
      }
      // numbering (bullets and numbered lists) gets fresh ids so lists don't merge into the first document's lists
      const numEls = [...all(wrap, 'numId', NS.w), ...copied.flatMap(c => all(c, 'numId', NS.w))].filter(e => wv(e, 'val') !== '0');
      const sNumRel = await src.relOf(D.path, 'numbering');
      if (numEls.length && sNumRel) {
        const sn = await src.get(sNumRel.path); let bn;
        if (!numPath) { numPath = base.uniquePath('word/numbering.xml'); bn = X(`${DECL}<w:numbering xmlns:w="${NS.w}"/>`); base.set(numPath, bn); base.setType(numPath, 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml'); await base.addRel(B.path, 'numbering', numPath); }
        else bn = await base.get(numPath);
        for (const a of [...sn.documentElement.attributes]) if (a.name.startsWith('xmlns:') && !bn.documentElement.hasAttribute(a.name)) bn.documentElement.setAttributeNS(NS.xmlns, a.name, a.value);
        let maxA = Math.max(-1, ...all(bn, 'abstractNum', NS.w).map(e => +wv(e, 'abstractNumId'))), maxN = Math.max(0, ...kids(bn.documentElement, 'num', NS.w).map(e => +wv(e, 'numId')));
        const absMap = {}, numMap = {}, firstNum = kid(bn.documentElement, 'num', NS.w), cleanup = kid(bn.documentElement, 'numIdMacAtCleanup', NS.w);
        for (const e of numEls) {
          const old = wv(e, 'val');
          if (!(old in numMap)) {
            const n = kids(sn.documentElement, 'num', NS.w).find(x => wv(x, 'numId') === old); if (!n) continue;
            const aid = wv(kid(n, 'abstractNumId', NS.w), 'val');
            if (!(aid in absMap)) { const an = kids(sn.documentElement, 'abstractNum', NS.w).find(x => wv(x, 'abstractNumId') === aid); if (!an) continue; const c = bn.importNode(an, true); absMap[aid] = String(++maxA); c.setAttributeNS(NS.w, 'w:abstractNumId', absMap[aid]); const ns = kid(c, 'nsid', NS.w); if (ns) ns.setAttributeNS(NS.w, 'w:val', hex8()); bn.documentElement.insertBefore(c, firstNum || cleanup || null); }
            const c = bn.importNode(n, true); numMap[old] = String(++maxN); c.setAttributeNS(NS.w, 'w:numId', numMap[old]); kid(c, 'abstractNumId', NS.w).setAttributeNS(NS.w, 'w:val', absMap[aid]); bn.documentElement.insertBefore(c, cleanup || null);
          }
          e.setAttributeNS(NS.w, 'w:val', numMap[old]);
        }
      }
      if (opt.brk !== 'none') { const p = bd.createElementNS(NS.w, 'w:p'), r = bd.createElementNS(NS.w, 'w:r'), br = bd.createElementNS(NS.w, 'w:br'); br.setAttributeNS(NS.w, 'w:type', 'page'); r.appendChild(br); p.appendChild(r); B.body.insertBefore(p, finalSect); }
      while (wrap.firstChild) B.body.insertBefore(wrap.firstChild, finalSect);
    }
    return base.blob('docx');
  }
  // Word -> Markdown / text
  async function docToMarkdown(pkg, md) {
    const D = await docInfo(pkg), rels = Object.fromEntries((await pkg.relList(D.path)).map(r => [r.id, r]));
    const stRel = await pkg.relOf(D.path, 'styles'), st = stRel ? await pkg.get(stRel.path) : null, names = {};
    const sNum = {}, sBase = {}; if (st) for (const s of all(st, 'style', NS.w)) { const id = wv(s, 'styleId'), n = kid(s, 'name', NS.w), pp = kid(s, 'pPr', NS.w), np = pp && kid(pp, 'numPr', NS.w), bo = kid(s, 'basedOn', NS.w); names[id] = n ? wv(n, 'val') : ''; if (np) sNum[id] = np; if (bo) sBase[id] = wv(bo, 'val'); }
    const styleNumPr = id => { for (let k = 0; id && k < 10; k++, id = sBase[id]) if (sNum[id]) return sNum[id]; return null; };
    const nRel = await pkg.relOf(D.path, 'numbering'), nd = nRel ? await pkg.get(nRel.path) : null;
    const numFmt = (numId, ilvl) => { if (!nd) return 'bullet'; const n = kids(nd.documentElement, 'num', NS.w).find(x => wv(x, 'numId') === numId); if (!n) return 'bullet'; const aid = wv(kid(n, 'abstractNumId', NS.w), 'val'); const an = kids(nd.documentElement, 'abstractNum', NS.w).find(x => wv(x, 'abstractNumId') === aid); const lvl = an && kids(an, 'lvl', NS.w).find(l => wv(l, 'ilvl') === ilvl); const f = lvl && kid(lvl, 'numFmt', NS.w); return f ? wv(f, 'val') : 'bullet'; };
    const on = el => el && !/^(0|false|off)$/.test(wv(el, 'val') || '');
    let words = 0, images = 0, tables = 0, paras = 0;
    const runs = (p) => {
      const segs = [];
      const walk = (node, link) => { for (const c of node.children) {
        if (c.localName === 'hyperlink') { const r = rels[c.getAttributeNS(NS.r, 'id')]; walk(c, r && r.ext ? r.target : link); }
        else if (c.localName === 'r') { const rp = kid(c, 'rPr', NS.w), b = on(rp && kid(rp, 'b', NS.w)), it = on(rp && kid(rp, 'i', NS.w)); let t = ''; for (const x of c.children) { if (x.localName === 't') t += x.textContent; else if (x.localName === 'tab') t += '\t'; else if (x.localName === 'br' && wv(x, 'type') !== 'page') t += md ? '  \n' : '\n'; else if (x.localName === 'drawing' || x.localName === 'pict') { images++; if (md) t += '![image]'; } } if (t) segs.push({ t, b, it, link }); }
        else if (['ins', 'smartTag', 'sdt', 'sdtContent', 'fldSimple', 'customXml'].includes(c.localName)) walk(c, link);
      } };
      walk(p);
      if (!md) return segs.map(s => s.t).join('');
      const merged = []; for (const s of segs) { const l = merged[merged.length - 1]; if (l && l.b === s.b && l.it === s.it && l.link === s.link) l.t += s.t; else merged.push({ ...s }); }
      return merged.map(s => { let t = s.t; const m = t.match(/^(\s*)(.*?)(\s*)$/s); if (!m[2]) return t; let core = m[2]; if (s.b && s.it) core = `***${core}***`; else if (s.b) core = `**${core}**`; else if (s.it) core = `*${core}*`; if (s.link) core = `[${core}](${s.link})`; return m[1] + core + m[3]; }).join('');
    };
    const out = []; const counters = {};
    const block = (el) => {
      if (el.localName === 'p') {
        paras++; const pp = kid(el, 'pPr', NS.w), sid = pp && kid(pp, 'pStyle', NS.w) ? wv(kid(pp, 'pStyle', NS.w), 'val') : '', nm = (names[sid] || sid || '').toLowerCase();
        const text = runs(el); words += (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
        const hm = nm.match(/^heading\s*(\d)$/) || sid.match(/^Heading(\d)$/i); const np = (pp && kid(pp, 'numPr', NS.w)) || styleNumPr(sid);
        if (!text.trim()) { out.push(''); return; }
        if (!md) { out.push(text); return; }
        if (nm === 'title') out.push('# ' + text.trim());
        else if (hm) out.push('#'.repeat(Math.min(6, +hm[1])) + ' ' + text.trim());
        else if (np) { const nid = wv(kid(np, 'numId', NS.w) || el, 'val') || '0', lv = wv(kid(np, 'ilvl', NS.w) || el, 'val') || '0'; const f = numFmt(nid, lv); const key = nid + ':' + lv; counters[key] = (counters[key] || 0) + 1; out.push('  '.repeat(+lv) + (f === 'bullet' || f === 'none' ? '- ' : counters[key] + '. ') + text.trim()); }
        else out.push(text);
      } else if (el.localName === 'tbl') {
        tables++; const rows = kids(el, 'tr', NS.w).map(tr => kids(tr, 'tc', NS.w).map(tc => kids(tc, 'p', NS.w).map(p => runs(p)).join(md ? ' ' : ' ').replace(/\|/g, md ? '\\|' : '|').trim()));
        if (!rows.length) return; if (md) { const n = Math.max(...rows.map(r => r.length)); out.push('', ...rows.map((r, i) => '| ' + [...r, ...Array(n - r.length).fill('')].join(' | ') + ' |' + (i === 0 ? '\n|' + ' --- |'.repeat(n) : '')), ''); } else out.push(...rows.map(r => r.join('\t')));
      } else if (el.localName === 'sdt') { const c = kid(el, 'sdtContent', NS.w); if (c) kids(c, '*').forEach(block); }
    };
    kids(D.body, '*').forEach(block);
    const text = out.join(md ? '\n\n' : '\n').replace(/\n{3,}/g, '\n\n').trim();
    // tighten lists: list items separated by blank lines -> single newlines
    const tight = md ? text.replace(/^((?:\s*)(?:- |\d+\. ).*)\n\n(?=\s*(?:- |\d+\. ))/gm, '$1\n').replace(/^((?:\s*)(?:- |\d+\. ).*)\n\n(?=\s*(?:- |\d+\. ))/gm, '$1\n') : text;
    return { text: tight, words, images, tables, paras };
  }
  // text / markdown -> docx
  async function makeDocx(src, opt) {
    await h.lib('jszip');
    const xe = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inline = s => { const out = []; const re = /(\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\))/g; let last = 0, m; const links = []; while ((m = re.exec(s))) { if (m.index > last) out.push([s.slice(last, m.index), '']); if (m[2]) out.push([m[2], '<w:b/><w:i/>']); else if (m[3] || m[4]) out.push([m[3] || m[4], '<w:b/>']); else if (m[5] || m[6]) out.push([m[5] || m[6], '<w:i/>']); else if (m[7]) out.push([m[7], '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/>']); else if (m[8]) out.push([m[8], '<w:color w:val="0563C1"/><w:u w:val="single"/>', m[9]]); last = re.lastIndex; } if (last < s.length) out.push([s.slice(last), '']); return out; };
    const rels = []; const runXml = s => inline(s).map(([t, pr, url]) => { const r = `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${xe(t)}</w:t></w:r>`; if (url) { const id = 'rIdL' + rels.length; rels.push(`<Relationship Id="${id}" Type="${REL}hyperlink" Target="${xe(url)}" TargetMode="External"/>`); return `<w:hyperlink r:id="${id}">${r}</w:hyperlink>`; } return r; }).join('');
    const para = (text, style, extra = '') => `<w:p>${style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>` : ''}${runXml(text)}</w:p>`;
    const lines = src.replace(/\r/g, '').split('\n'); const body = []; let nums = [], curNum = null, listKind = null; let i = 0;
    if (opt.title) body.push(para(opt.title, 'Title'));
    while (i < lines.length) {
      const l = lines[i];
      if (/^\s*\|.*\|\s*$/.test(l)) { const rows = []; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map(c => c.trim())); i++; } const n = Math.max(...rows.map(r => r.length)); body.push(`<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>${'<w:gridCol/>'.repeat(n)}</w:tblGrid>${rows.map((r, ri) => `<w:tr>${Array.from({ length: n }, (_, ci) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${ri === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ''}</w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr>${runXml(ri === 0 ? `**${r[ci] || ''}**` : r[ci] || '')}</w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`); body.push('<w:p/>'); listKind = null; continue; }
      let m;
      if ((m = l.match(/^(#{1,3})\s+(.*)$/))) body.push(para(m[2], 'Heading' + m[1].length));
      else if (/^\s*(---+|\*\*\*+)\s*$/.test(l)) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      else if ((m = l.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/))) { const kind = /\d/.test(m[2]) ? 'num' : 'bul'; const lvl = Math.min(2, Math.floor(m[1].replace(/\t/g, '  ').length / 2)); if (kind === 'num' && (listKind !== 'num' || curNum == null)) { nums.push(nums.length + 3); curNum = nums[nums.length - 1]; } listKind = kind; body.push(para(m[3], 'ListParagraph', `<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${kind === 'num' ? curNum : 1}"/></w:numPr>`)); i++; continue; }
      else if ((m = l.match(/^>\s?(.*)$/))) body.push(para(m[1], 'Quote'));
      else if (l.trim()) body.push(para(l, ''));
      listKind = null; i++;
    }
    const font = opt.font || 'Calibri', sz = Math.round((opt.size || 11) * 2);
    const z = new JSZip();
    z.file('[Content_Types].xml', `${DECL}<Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/></Types>`);
    z.file('_rels/.rels', `${DECL}<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`);
    z.file('word/_rels/document.xml.rels', `${DECL}<Relationships xmlns="${NS.rel}"><Relationship Id="rId1" Type="${REL}styles" Target="styles.xml"/><Relationship Id="rId2" Type="${REL}numbering" Target="numbering.xml"/><Relationship Id="rId3" Type="${REL}settings" Target="settings.xml"/>${rels.join('')}</Relationships>`);
    z.file('word/settings.xml', `${DECL}<w:settings xmlns:w="${NS.w}"><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`);
    const pg = opt.page === 'a4' ? '<w:pgSz w:w="11906" w:h="16838"/>' : '<w:pgSz w:w="12240" w:h="15840"/>';
    z.file('word/document.xml', `${DECL}<w:document xmlns:w="${NS.w}" xmlns:r="${NS.r}"><w:body>${body.join('')}<w:sectPr>${pg}<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`);
    const hd = (id, name, size, before, color = '1F3864') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${+id.slice(-1) - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="${color}"/><w:sz w:val="${size}"/></w:rPr></w:style>`;
    z.file('word/styles.xml', `${DECL}<w:styles xmlns:w="${NS.w}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${xe(font)}" w:hAnsi="${xe(font)}" w:eastAsia="${xe(font)}" w:cs="${xe(font)}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="${sz + 34}"/></w:rPr></w:style>${hd('Heading1', 'heading 1', sz + 14, 360)}${hd('Heading2', 'heading 2', sz + 8, 280)}${hd('Heading3', 'heading 3', sz + 4, 240, '2F5496')}<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720" w:right="720"/></w:pPr><w:rPr><w:i/><w:color w:val="595959"/></w:rPr></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join('')}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`);
    const lvls = (fmt) => [0, 1, 2].map(l => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${fmt === 'bullet' ? 'bullet' : ['decimal', 'lowerLetter', 'lowerRoman'][l]}"/><w:lvlText w:val="${fmt === 'bullet' ? ['•', '◦', '▪'][l] : `%${l + 1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (l + 1)}" w:hanging="360"/></w:pPr>${fmt === 'bullet' && l !== 1 ? '' : ''}</w:lvl>`).join('');
    z.file('word/numbering.xml', `${DECL}<w:numbering xmlns:w="${NS.w}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${lvls('bullet')}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${lvls('num')}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>${nums.map(n => `<w:num w:numId="${n}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`);
    return z.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: MIME.docx });
  }
  // find & replace across runs inside each paragraph
  function replaceInDoc(d, re, rep) {
    let count = 0;
    for (const p of all(d, 'p', NS.w)) {
      const ts = all(p, 't', NS.w).filter(t => { let a = t.parentNode; while (a && !(a.localName === 'p' && a.namespaceURI === NS.w)) a = a.parentNode; return a === p; });
      if (!ts.length) continue; const full = ts.map(t => t.textContent).join(''); re.lastIndex = 0; const ms = [...full.matchAll(re)].filter(m => m[0].length); if (!ms.length) continue;
      const starts = []; let acc = 0; for (const t of ts) { starts.push(acc); acc += t.textContent.length; }
      const at = pos => { let i = ts.length - 1; while (i > 0 && starts[i] > pos) i--; return i; };
      for (const m of ms.reverse()) {
        const s = m.index, e = s + m[0].length, a = at(s), b = at(e - 1); const r = m[0].replace(new RegExp(re.source, re.flags.replace('g', '')), rep);
        const ta = ts[a], tb = ts[b], oa = s - starts[a], ob = e - starts[b];
        if (a === b) ta.textContent = ta.textContent.slice(0, oa) + r + ta.textContent.slice(ob);
        else { const tail = tb.textContent.slice(ob); ta.textContent = ta.textContent.slice(0, oa) + r; for (let k = a + 1; k < b; k++) ts[k].textContent = ''; tb.textContent = tail; }
        [ta, tb].forEach(t => t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')); count++;
        // recompute starts for earlier matches (only nodes at/after a changed)
        acc = 0; ts.forEach((t, i) => { starts[i] = acc; acc += t.textContent.length; });
      }
    }
    return count;
  }

  // ---------- Excel (ExcelJS) ----------
  const excel = () => h.lib('excel');
  async function loadBook(f) {
    await excel(); const wb = new ExcelJS.Workbook();
    if (/\.(csv|tsv|txt)$/i.test(f.name)) { const rows = T.csv.parseCSV(await h.fileText(f)); const ws = wb.addWorksheet(safeName(h.base(f.name), new Set())); rows.forEach(r => ws.addRow(r.map(numify))); return wb; }
    const e = h.ext(f.name); if (e === 'xls') throw new Error(`${f.name} is an older Excel 97-2003 file. Open it in Excel, Google Sheets or LibreOffice and save it as .xlsx first.`);
    try { await wb.xlsx.load(await h.fileBuf(f)); } catch (err) { console.error(err); throw new Error(`Couldn’t read ${f.name}. It may be password-protected or damaged.`); }
    return wb;
  }
  const numify = v => typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) && !/^0\d/.test(v.trim()) && v.trim().length < 16 ? +v : v;
  const safeName = (n, used) => { let b = String(n).replace(/[\[\]:*?/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31) || 'Sheet', s = b, k = 2; while (used.has(s.toLowerCase())) { const suf = ` (${k++})`; s = b.slice(0, 31 - suf.length) + suf; } used.add(s.toLowerCase()); return s; };
  const plain = v => { if (v == null) return ''; if (v instanceof Date) return v; if (typeof v === 'object') { if ('result' in v) return plain(v.result); if (v.richText) return v.richText.map(r => r.text).join(''); if ('text' in v) return typeof v.text === 'object' ? plain(v.text) : v.text; if (v.error) return v.error; if ('formula' in v || 'sharedFormula' in v) return ''; return ''; } return v; };
  const cellStr = v => { v = plain(v); return v instanceof Date ? (v.getUTCHours() || v.getUTCMinutes() ? v.toISOString().replace('T', ' ').slice(0, 16) : v.toISOString().slice(0, 10)) : String(v); };
  function copySheet(src, dst, srcWb, dstWb, formulas = true) {
    const cols = src.columnCount; for (let c = 1; c <= cols; c++) { const sc = src.getColumn(c), dc = dst.getColumn(c); if (sc.width) dc.width = sc.width; if (sc.hidden) dc.hidden = true; }
    src.eachRow({ includeEmpty: true }, (row, r) => { const d = dst.getRow(r); if (row.height) d.height = row.height; if (row.hidden) d.hidden = true;
      row.eachCell({ includeEmpty: false }, (cell, c) => { const dc = d.getCell(c); let v = cell.value;
        if (v && typeof v === 'object' && 'sharedFormula' in v) v = formulas && cell.formula ? { formula: cell.formula, result: v.result } : plain(v);
        else if (v && typeof v === 'object' && 'formula' in v) v = formulas ? { formula: v.formula, result: v.result } : plain(v);
        else if (v && typeof v === 'object' && !(v instanceof Date)) v = structuredClone(v);
        dc.value = v; if (cell.style) dc.style = structuredClone(cell.style); if (cell.note) dc.note = structuredClone(cell.note); }); });
    try { for (const m of src.model.merges || []) dst.mergeCells(m); } catch (e) { }
    try { if (src.views?.length) dst.views = structuredClone(src.views); if (src.autoFilter) dst.autoFilter = structuredClone(src.autoFilter); } catch (e) { }
    try { for (const im of src.getImages()) { const med = srcWb.getImage(+im.imageId); if (!med) continue; const id = dstWb.addImage({ buffer: med.buffer, base64: med.base64, extension: med.extension }); dst.addImage(id, { tl: im.range.tl, br: im.range.br, ext: im.range.ext, editAs: im.range.editAs }); } } catch (e) { console.warn('image copy skipped', e); }
    if (src.state && src.state !== 'visible') dst.state = src.state;
    if (src.properties?.tabColor) dst.properties.tabColor = structuredClone(src.properties.tabColor);
  }
  const saveBook = async (wb, name) => h.save(new Blob([await wb.xlsx.writeBuffer()], { type: MIME.xlsx }), name);
  const sheetRows = ws => { const rows = []; ws.eachRow({ includeEmpty: true }, (row, r) => { const vals = []; for (let c = 1; c <= ws.columnCount; c++) { const cell = row.getCell(c); vals.push(cell.isMerged && cell.master && cell.master.address !== cell.address ? '' : plain(cell.value)); } rows[r - 1] = vals; }); for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = []; while (rows.length && rows[rows.length - 1].every(v => v === '' || v == null)) rows.pop(); const w = Math.max(0, ...rows.map(r => { let n = r.length; while (n && (r[n - 1] === '' || r[n - 1] == null)) n--; return n; })); return rows.map(r => r.slice(0, w)); };
  const autoWidth = ws => ws.columns.forEach(col => { let m = 8; col.eachCell({ includeEmpty: false }, c => { m = Math.max(m, Math.min(60, cellStr(c.value).length + 2)); }); col.width = m; });

  // ---------- generic Office helpers ----------
  async function officeStats(pkg) {
    const k = kindOf(pkg.name), out = [];
    try {
      if (k === 'pptx') { const D = await deck(pkg); out.push(['Slides', String(D.slides.length)]); if (D.size) out.push(['Slide size', `${(D.size[0] / 914400 * 2.54).toFixed(1)} × ${(D.size[1] / 914400 * 2.54).toFixed(1)} cm (${(D.size[0] / D.size[1]).toFixed(2)}:1)`]); }
      if (k === 'docx') { const r = await docToMarkdown(pkg, false); out.push(['Words', h.num(r.words, 0)], ['Paragraphs', h.num(r.paras, 0)], ['Tables', String(r.tables)]); }
      if (k === 'xlsx') { const wbp = await pkg.main(), wd = await pkg.get(wbp); out.push(['Sheets', all(wd, 'sheet').map(s => s.getAttribute('name')).join(', ')]); }
    } catch (e) { }
    out.push(['Images & media', String(pkg.files().filter(p => /\/media\//.test(p)).length)]);
    return out;
  }
  const PERSON_PARTS = /(comments|commentsExtended|commentsIds|commentAuthors|authors|people|persons?\/person|threadedComments\/threadedComment)\d*\.xml$/i;
  async function anonymize(pkg) {
    let n = 0;
    for (const p of pkg.files().filter(p => p.endsWith('.xml') && !p.startsWith('docProps/'))) {
      const isPeople = PERSON_PARTS.test(p), isBody = /(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/.test(p);
      if (!isPeople && !isBody) continue;
      const d = await pkg.get(p); let changed = false;
      for (const el of d.getElementsByTagName('*')) {
        for (const a of [...el.attributes]) { const ln = a.localName; if (ln === 'author' || (isPeople && (ln === 'displayName' || (ln === 'name' && /author|person/i.test(el.localName))))) { if (a.value !== 'Author') { a.value = 'Author'; changed = true; n++; } } else if (ln === 'initials') { a.value = 'A'; changed = true; } else if (isPeople && (ln === 'userId' || ln === 'providerId')) { a.value = ln === 'providerId' ? 'None' : ''; changed = true; } }
        if (isPeople && el.localName === 'author' && !el.children.length && el.textContent && el.textContent !== 'Author') { el.textContent = 'Author'; changed = true; n++; }
      }
      all(d, 'presenceInfo').forEach(e => { e.remove(); changed = true; });
    }
    return n;
  }
  async function readProps(pkg) {
    const props = [];
    const core = await pkg.get('docProps/core.xml'), app = await pkg.get('docProps/app.xml'), custom = await pkg.get('docProps/custom.xml');
    const L = { title: 'Title', subject: 'Subject', creator: 'Author', keywords: 'Keywords', description: 'Comments', lastModifiedBy: 'Last saved by', revision: 'Revision', created: 'Created', modified: 'Modified', category: 'Category', contentStatus: 'Status', lastPrinted: 'Last printed' };
    if (core) for (const el of core.documentElement.children) if (el.textContent.trim()) props.push([L[el.localName] || el.localName, el.textContent.trim()]);
    if (app) for (const n of ['Company', 'Manager', 'Application', 'TotalTime', 'Template']) { const e = kid(app.documentElement, n); if (e && e.textContent.trim()) props.push([n === 'TotalTime' ? 'Editing time (min)' : n, e.textContent.trim()]); }
    if (custom) for (const el of custom.documentElement.children) props.push(['Custom: ' + el.getAttribute('name'), el.textContent.trim()]);
    const people = new Set();
    for (const p of pkg.files().filter(p => p.endsWith('.xml') && (PERSON_PARTS.test(p) || /document\.xml$/.test(p)))) { const d = await pkg.get(p); for (const el of d.getElementsByTagName('*')) { const a = el.getAttributeNS(NS.w, 'author') || el.getAttribute('author') || (el.localName === 'cmAuthor' || el.localName === 'author' && el.hasAttribute('name') ? el.getAttribute('name') : '') || (el.localName === 'person' ? el.getAttribute('displayName') || el.getAttributeNS('*', 'author') : ''); if (a) people.add(a); if (el.localName === 'author' && !el.children.length && el.textContent.trim() && /comments/.test(p)) people.add(el.textContent.trim()); } }
    return { props, people: [...people].filter(x => x && x !== 'Author') };
  }
  async function cleanProps(pkg, alsoContent) {
    const core = await pkg.get('docProps/core.xml');
    if (core) for (const el of [...core.documentElement.children]) { const ln = el.localName; if (['creator', 'lastModifiedBy', 'revision', 'lastPrinted', 'created', 'modified', 'identifier', 'language'].includes(ln) || (alsoContent && ['title', 'subject', 'keywords', 'description', 'category', 'contentStatus'].includes(ln))) el.remove(); }
    const app = await pkg.get('docProps/app.xml');
    if (app) for (const n of ['Company', 'Manager', 'TotalTime', 'Template', 'HyperlinkBase']) { const e = kid(app.documentElement, n); if (e) e.remove(); }
    if (pkg.has('docProps/custom.xml')) { pkg.remove('docProps/custom.xml'); const r = (await pkg.relList('')).find(r => r.path === 'docProps/custom.xml'); if (r) r.el.remove(); }
    // Word keeps a "people" list and editing-session ids; drop the people list's identity info via anonymize()
  }

  const docxCheck = f => kindOf(f.name) === 'docx', pptxCheck = f => kindOf(f.name) === 'pptx', xlsxCheck = f => kindOf(f.name) === 'xlsx' || /\.(csv|tsv)$/i.test(f.name);

  T.add('office', [
    // ----- Word -----
    { id: 'word-merge', name: 'Merge Word Documents', desc: 'Combine several .docx files into one, in the order you choose, keeping images, tables, lists and styles.', kw: 'combine join word docx documents append', accepts: ['docx'], ab: 'W+',
      run: root => fileQueue(root, { accept: ACC.docx, label: 'Choose Word documents (.docx) or drop them here', empty: 'Add two or more Word documents. The first one sets the page size, margins, headers and footers.', firstNote: 'sets page layout', button: 'Merge and save', check: docxCheck, badMsg: 'only .docx files can be merged.', fields: [{ id: 'brk', label: 'Between documents', type: 'select', value: 'page', options: [['page', 'Start each on a new page'], ['none', 'Run straight on']] }],
        go: async (files, v, p, msg) => { const blob = await mergeDocs(files, v, msg); msg(`Merged ${files.length} documents`); await h.save(blob, 'merged.docx'); h.$('[data-extra]', p).innerHTML = '<p class="muted" style="margin-top:12px">Comments from the added documents are left out. Where two documents use a style with the same name, the first document’s look is used.</p>'; } }) },
    { id: 'word-to-text', name: 'Word to Text or Markdown', desc: 'Pull the text out of a .docx as plain text or Markdown, with headings, lists, links and tables. Shows a word count too.', kw: 'docx extract text markdown convert word count', accepts: ['docx'], ab: 'WT',
      run: root => oneFile(root, { accept: ACC.docx, label: 'Choose a Word document (.docx)', load: async (f, body) => {
        const pkg = await Pkg.open(f); body.innerHTML = `<div class="row">${h.fieldHTML({ id: 'fmt', label: 'Format', type: 'select', value: 'md', options: [['md', 'Markdown'], ['txt', 'Plain text']] })}</div><div data-s style="margin:12px 0"></div><textarea id="tout" readonly style="min-height:46vh"></textarea><div class="row" style="margin-top:10px"><button class="btn" data-c>Copy</button><button class="btn pri" data-s2>Save</button></div>`;
        const run = async () => { const md = h.$('#f-fmt', body).value === 'md'; const r = await docToMarkdown(pkg, md); h.$('#tout', body).value = r.text; h.$('[data-s]', body).innerHTML = h.stats([['Words', h.num(r.words, 0)], ['Characters', h.num(r.text.length, 0)], ['Reading time', Math.max(1, Math.round(r.words / 230)) + ' min'], ['Tables', String(r.tables)], ['Images', String(r.images)]]); };
        h.$('#f-fmt', body).onchange = run; h.$('[data-c]', body).onclick = () => h.copy(h.$('#tout', body).value); h.$('[data-s2]', body).onclick = () => h.save(h.$('#tout', body).value, h.base(f.name) + (h.$('#f-fmt', body).value === 'md' ? '.md' : '.txt')); await run();
      } }) },
    { id: 'word-find-replace', name: 'Find & Replace in Word', desc: 'Replace words or phrases throughout a .docx, including headers, footers and footnotes, and keep the formatting.', kw: 'docx find replace word edit text bulk', accepts: ['docx'], ab: 'FR',
      run: root => oneFile(root, { accept: ACC.docx, label: 'Choose a Word document (.docx)', load: async (f, body) => {
        body.innerHTML = `<div class="row">${h.fieldHTML({ id: 'find', label: 'Find', value: '' })}${h.fieldHTML({ id: 'rep', label: 'Replace with', value: '' })}</div><div class="row" style="margin-top:8px">${h.fieldHTML({ id: 'case', label: 'Match case', type: 'checkbox' })}${h.fieldHTML({ id: 'word', label: 'Whole words only', type: 'checkbox' })}${h.fieldHTML({ id: 'rx', label: 'Regular expression', type: 'checkbox' })}</div><div class="row" style="margin-top:12px"><button class="btn" data-count>Count matches</button><button class="btn pri" data-go>Replace and save</button><span data-i class="muted"></span></div>`;
        const build = () => { const v = h.readFields(body, [{ id: 'find' }, { id: 'case', type: 'checkbox' }, { id: 'word', type: 'checkbox' }, { id: 'rx', type: 'checkbox' }]); if (!v.find) throw new Error('Type something to find.'); let s = v.rx ? v.find : v.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); if (v.word) s = `(?<![\\p{L}\\p{N}_])(?:${s})(?![\\p{L}\\p{N}_])`; return new RegExp(s, 'gu' + (v.case ? '' : 'i')); };
        const doIt = async (save) => { const re = build(), pkg = await Pkg.open(f), main = await pkg.main(); const parts = [main, ...(await pkg.relList(main)).filter(r => /\/(header|footer|footnotes|endnotes)$/.test(r.type)).map(r => r.path)]; let n = 0; const rep = h.$('#f-rx', body).checked ? h.$('#f-rep', body).value : h.$('#f-rep', body).value.replace(/\$/g, '$$$$'); for (const p of parts) { const d = await pkg.get(p); if (d) n += replaceInDoc(d, re, rep); } h.$('[data-i]', body).textContent = `${n} ${save ? 'replaced' : 'found'}`; if (save && n) await h.save(await pkg.blob('docx'), h.base(f.name) + '-edited.docx'); else if (save) h.toast('No matches, so nothing was changed.'); };
        h.$('[data-count]', body).onclick = e => h.busy(e.target, () => doIt(false)); h.$('[data-go]', body).onclick = e => h.busy(e.target, () => doIt(true));
      } }) },
    { id: 'text-to-word', name: 'Text or Markdown to Word', desc: 'Turn plain text or Markdown into a clean .docx with headings, bullet and numbered lists, tables and links.', kw: 'create word document docx from text markdown convert', ab: 'TW',
      run: root => { const p = h.panel(root, `<div class="row">${h.fieldHTML({ id: 'title', label: 'Document title (optional)', value: '' })}${h.fieldHTML({ id: 'font', label: 'Font', type: 'select', value: 'Calibri', options: ['Calibri', 'Arial', 'Aptos', 'Georgia', 'Times New Roman', 'Garamond', 'Verdana'] })}${h.fieldHTML({ id: 'size', label: 'Size (pt)', type: 'number', value: 11 })}${h.fieldHTML({ id: 'page', label: 'Paper', type: 'select', value: 'letter', options: [['letter', 'US Letter'], ['a4', 'A4']] })}</div>${h.fieldHTML({ id: 'src', label: 'Text (Markdown works: # Heading, - bullet, 1. list, **bold**, *italic*, | table |, --- for a page break)', type: 'textarea', prose: true, rows: 14, value: '# Weekly update\n\nThis week we finished the **new onboarding flow** and started testing.\n\n## Done\n- Signup screens redesigned\n- Welcome email sent on day one\n  - Includes a short video\n\n## Next\n1. Run five user interviews\n2. Fix the top three issues\n\n| Task | Owner | Due |\n| --- | --- | --- |\n| Interviews | Sam | Friday |\n| Bug fixes | Priya | Next week |\n\nQuestions? Reply to this email.' })}<div class="row" style="margin-top:12px"><button class="btn pri" data-go>Save as Word (.docx)</button></div>`);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { const v = h.readFields(p, [{ id: 'title' }, { id: 'font' }, { id: 'size', type: 'number' }, { id: 'page' }, { id: 'src' }]); await h.save(await makeDocx(v.src, v), (v.title ? v.title.replace(/[^\w\- ]+/g, '').trim() || 'document' : 'document') + '.docx'); }); } },
    // ----- PowerPoint -----
    { id: 'pptx-merge', name: 'Merge PowerPoint Decks', desc: 'Combine several .pptx presentations into one deck. Each deck keeps its own design, layouts and media.', kw: 'combine join powerpoint pptx slides decks presentations append', accepts: ['pptx'], ab: 'P+',
      run: root => fileQueue(root, { accept: ACC.pptx, label: 'Choose PowerPoint files (.pptx) or drop them here', empty: 'Add two or more presentations. Slides are added in this order.', button: 'Merge and save', check: pptxCheck, badMsg: 'only .pptx files can be merged.', fields: [{ id: 'sec', label: 'Put each deck in its own section', type: 'checkbox', value: true }],
        go: async (files, v, p, msg) => { const r = await mergeDecks(files, v.sec, msg); msg(`${r.total} slides from ${files.length} decks`); await h.save(r.blob, 'merged.pptx'); h.$('[data-extra]', p).innerHTML = (r.warn.length ? `<p class="err" style="margin-top:12px">${r.warn.map(esc).join('<br>')}</p>` : '') + '<p class="muted" style="margin-top:12px">Speaker notes and comments from the added decks are left out; the first deck keeps its own.</p>'; } }) },
    { id: 'pptx-organize', name: 'Remove, Reorder or Extract Slides', desc: 'Delete slides, change their order, keep only some, or save each slide as its own .pptx.', kw: 'delete remove slides reorder rearrange extract split powerpoint pptx', accepts: ['pptx'], ab: 'PO',
      run: root => oneFile(root, { accept: ACC.pptx, label: 'Choose a PowerPoint file (.pptx)', load: async (f, body) => {
        const pkg = await Pkg.open(f), D = await deck(pkg); if (!D.slides.length) throw new Error('This presentation has no slides.');
        const info = []; for (const s of D.slides) info.push(await slideText(pkg, s.path));
        let order = D.slides.map((_, i) => i), keep = new Set(order);
        body.innerHTML = `<div class="row"><label class="f"><span>Quick select (e.g. 1-3, 7, 10-)</span><input type="text" id="qs" placeholder="Slide numbers to keep"></label><button class="btn" data-qs>Keep only these</button><button class="btn" data-all>Select all</button><button class="btn" data-none>Select none</button></div><div data-l class="files" style="margin-top:12px"></div><div class="row" style="margin-top:12px"><button class="btn pri" data-save>Save deck</button><button class="btn" data-each>Save each kept slide as its own file (.zip)</button><span class="muted" data-i></span></div>`;
        const draw = () => { const L = h.$('[data-l]', body); L.innerHTML = ''; order.forEach((idx, pos) => { const s = info[idx], k = keep.has(idx); const r = h.div(`<label style="display:flex;gap:10px;align-items:flex-start;flex:1;cursor:pointer;min-width:0"><input type="checkbox"${k ? ' checked' : ''} aria-label="Keep slide ${idx + 1}" style="margin-top:4px"><span style="min-width:0;white-space:normal;${k ? '' : 'opacity:.45;text-decoration:line-through'}"><b>Slide ${idx + 1}</b>${s.hidden ? ' <span class="muted">(hidden)</span>' : ''} · ${esc(s.title || s.lines[0] || '(no text)')}<br><small class="muted">${esc((s.title ? s.lines : s.lines.slice(1)).join(' · ').slice(0, 160))}</small></span></label>`, 'file'); h.$('input', r).onchange = e => { e.target.checked ? keep.add(idx) : keep.delete(idx); draw(); }; r.appendChild(h.btn('↑', () => { if (pos) { [order[pos - 1], order[pos]] = [order[pos], order[pos - 1]]; draw(); } })); r.appendChild(h.btn('↓', () => { if (pos < order.length - 1) { [order[pos + 1], order[pos]] = [order[pos], order[pos + 1]]; draw(); } })); L.appendChild(r); }); h.$('[data-i]', body).textContent = `${keep.size} of ${order.length} slides kept`; };
        const kept = () => order.filter(i => keep.has(i));
        h.$('[data-qs]', body).onclick = () => { const s = h.$('#qs', body).value, n = order.length, sel = new Set(); try { for (const part of s.split(',').map(x => x.trim()).filter(Boolean)) { const m = part.match(/^(\d*)\s*-\s*(\d*)$/); if (m) { for (let i = m[1] ? +m[1] : 1; i <= (m[2] ? +m[2] : n); i++) if (i >= 1 && i <= n) sel.add(i - 1); } else if (/^\d+$/.test(part)) sel.add(+part - 1); else throw 0; } } catch (e) { h.toast('Use forms like 1-3, 5, 8-'); return; } keep = sel; draw(); };
        h.$('[data-all]', body).onclick = () => { keep = new Set(order); draw(); }; h.$('[data-none]', body).onclick = () => { keep = new Set(); draw(); };
        h.$('[data-save]', body).onclick = e => h.busy(e.target, async () => { const k = kept(); if (!k.length) throw new Error('Keep at least one slide.'); await h.save(await keepSlides(f, k), h.base(f.name) + '-edited.pptx'); });
        h.$('[data-each]', body).onclick = e => h.busy(e.target, async () => { const k = kept(); if (!k.length) throw new Error('Keep at least one slide.'); const out = []; for (const i of k) { h.$('[data-i]', body).textContent = `Saving slide ${i + 1}…`; out.push({ name: `${h.base(f.name)}-slide-${String(i + 1).padStart(2, '0')}.pptx`, data: await keepSlides(f, [i]) }); } await h.saveZip(out, h.base(f.name) + '-slides.zip'); draw(); });
        draw();
      } }) },
    { id: 'pptx-to-text', name: 'PowerPoint to Text', desc: 'Get all slide text and speaker notes from a .pptx as an outline you can copy or save.', kw: 'extract text speaker notes outline powerpoint pptx script', accepts: ['pptx'], ab: 'PT',
      run: root => oneFile(root, { accept: ACC.pptx, label: 'Choose a PowerPoint file (.pptx)', load: async (f, body) => {
        const pkg = await Pkg.open(f), D = await deck(pkg); const parts = []; let words = 0;
        for (const [i, s] of D.slides.entries()) { const t = await slideText(pkg, s.path); const lines = [`## Slide ${i + 1}${t.title ? ': ' + t.title : ''}`, ...t.lines.map(l => '- ' + l)]; if (t.notes.length) lines.push('', '**Notes:** ' + t.notes.join(' ')); parts.push(lines.join('\n')); words += (t.title + ' ' + t.lines.join(' ') + ' ' + t.notes.join(' ')).split(/\s+/).filter(Boolean).length; }
        const text = `# ${h.base(f.name)}\n\n` + parts.join('\n\n');
        body.innerHTML = h.stats([['Slides', String(D.slides.length)], ['Words', h.num(words, 0)]]) + `<textarea id="tout" readonly style="min-height:46vh;margin-top:12px">${esc(text)}</textarea><div class="row" style="margin-top:10px"><button class="btn" data-c>Copy</button><button class="btn pri" data-s>Save .md</button><button class="btn" data-t>Save .txt</button></div>`;
        h.$('[data-c]', body).onclick = () => h.copy(text); h.$('[data-s]', body).onclick = () => h.save(text, h.base(f.name) + '.md'); h.$('[data-t]', body).onclick = () => h.save(text.replace(/^#+ /gm, '').replace(/\*\*/g, ''), h.base(f.name) + '.txt');
      } }) },
    // ----- Excel -----
    { id: 'excel-merge', name: 'Merge Excel Files', desc: 'Combine .xlsx and .csv files: put every sheet into one workbook, or stack all the rows into a single sheet.', kw: 'combine join excel xlsx spreadsheets workbooks sheets csv append stack', accepts: ['xlsx', 'csv'], ab: 'X+',
      run: root => fileQueue(root, { accept: ACC.xlsx, label: 'Choose Excel or CSV files or drop them here', empty: 'Add one or more spreadsheets (.xlsx or .csv). With one workbook, its sheets can be stacked into one.', button: 'Merge and save', check: xlsxCheck, badMsg: 'only .xlsx and .csv files are supported.', min: 1,
        fields: [{ id: 'mode', label: 'How to combine', type: 'select', value: 'sheets', options: [['sheets', 'Each sheet as its own tab (keeps formatting)'], ['stack', 'Stack all rows into one sheet']] }, { id: 'which', label: 'Sheets to use', type: 'select', value: 'all', options: [['all', 'All sheets'], ['first', 'First sheet of each file']] }, { id: 'hdr', label: 'First row is a header (stack: keep it once)', type: 'checkbox', value: true }, { id: 'src', label: 'Add a “Source” column (stack)', type: 'checkbox', value: false }],
        go: async (files, v, p, msg) => {
          await excel(); const out = new ExcelJS.Workbook(); out.creator = ''; const used = new Set(); let sheets = 0, rowsN = 0; let header = null; const stack = v.mode === 'stack' ? out.addWorksheet('Combined') : null; if (stack) used.add('combined');
          for (const f of files) { msg(`Reading ${f.name}…`); const wb = await loadBook(f); const list = v.which === 'first' ? wb.worksheets.slice(0, 1) : wb.worksheets;
            for (const ws of list) { sheets++;
              if (!stack) { const name = safeName(files.length === 1 ? ws.name : list.length === 1 ? h.base(f.name) : `${h.base(f.name).slice(0, 15)} - ${ws.name}`, used); copySheet(ws, out.addWorksheet(name), wb, out); rowsN += ws.actualRowCount; continue; }
              const rows = sheetRows(ws); if (!rows.length) continue; let body = rows;
              if (v.hdr) { const hr = rows[0].map(cellStr); body = rows.slice(1); if (!header) { header = hr; stack.addRow(v.src ? ['Source', ...hr] : hr).font = { bold: true }; } else if (hr.join('\u0001') !== header.join('\u0001')) { // different columns: line up by header name
                  hr.forEach(c => { if (c && !header.includes(c)) header.push(c); }); stack.getRow(1).values = v.src ? ['Source', ...header] : header; stack.getRow(1).font = { bold: true }; const idx = hr.map(c => header.indexOf(c)); body = body.map(r => { const o = Array(header.length).fill(''); r.forEach((x, i) => { if (idx[i] >= 0) o[idx[i]] = x; }); return o; }); } }
              const srcName = list.length > 1 ? `${f.name} / ${ws.name}` : f.name;
              for (const r of body) { if (r.every(x => x === '' || x == null)) continue; stack.addRow(v.src ? [srcName, ...r] : r); rowsN++; }
            } }
          if (stack) { stack.views = [{ state: 'frozen', ySplit: v.hdr ? 1 : 0 }]; autoWidth(stack); }
          msg(stack ? `${h.num(rowsN, 0)} rows from ${sheets} sheets` : `${sheets} sheets in one workbook`); await saveBook(out, 'merged.xlsx');
          h.$('[data-extra]', p).innerHTML = stack ? '<p class="muted" style="margin-top:12px">Stacked sheets keep values (formula results), not formatting. Columns are matched by header name.</p>' : '<p class="muted" style="margin-top:12px">Values, formulas, formatting, merged cells, column widths and pictures are kept. Charts, pivot tables and formulas that point to other sheets by name may need checking.</p>';
        } }) },
    { id: 'excel-split', name: 'Split Excel Workbook', desc: 'Save every sheet of a workbook as its own .xlsx file, or pick the sheets you want.', kw: 'split excel workbook sheets separate files extract tab', accepts: ['xlsx'], ab: 'XS',
      run: root => oneFile(root, { accept: '.xlsx,.xlsm,.xltx', label: 'Choose an Excel workbook (.xlsx)', load: async (f, body) => {
        const wb = await loadBook(f); body.innerHTML = `<div class="files">${wb.worksheets.map((ws, i) => `<label class="file"><input type="checkbox" data-i="${i}" checked><span style="flex:1">${esc(ws.name)}${ws.state !== 'visible' ? ' <span class="muted">(hidden)</span>' : ''}</span><span class="muted">${ws.actualRowCount} rows</span></label>`).join('')}</div><div class="row" style="margin-top:12px"><button class="btn pri" data-each>Save each as its own file (.zip)</button><button class="btn" data-one>Save chosen sheets as one workbook</button></div>`;
        const chosen = () => h.$$('[data-i]', body).filter(c => c.checked).map(c => wb.worksheets[+c.dataset.i]);
        const one = (sheets) => { const out = new ExcelJS.Workbook(); for (const ws of sheets) copySheet(ws, out.addWorksheet(ws.name), wb, out); return out; };
        h.$('[data-each]', body).onclick = e => h.busy(e.target, async () => { const s = chosen(); if (!s.length) throw new Error('Choose at least one sheet.'); const out = []; for (const ws of s) out.push({ name: `${h.base(f.name)} - ${ws.name.replace(/[\\/:*?"<>|]/g, ' ')}.xlsx`, data: new Blob([await one([ws]).xlsx.writeBuffer()]) }); await h.saveZip(out, h.base(f.name) + '-sheets.zip'); });
        h.$('[data-one]', body).onclick = e => h.busy(e.target, async () => { const s = chosen(); if (!s.length) throw new Error('Choose at least one sheet.'); await saveBook(one(s), h.base(f.name) + '-selected.xlsx'); });
      } }) },
    { id: 'excel-to-csv', name: 'Excel to CSV or JSON', desc: 'Preview any sheet in a .xlsx and save it as CSV or JSON, or save every sheet as CSV at once.', kw: 'excel xlsx to csv json convert export sheet viewer', accepts: ['xlsx'], ab: 'XC',
      run: root => oneFile(root, { accept: '.xlsx,.xlsm,.xltx', label: 'Choose an Excel workbook (.xlsx)', load: async (f, body) => {
        const wb = await loadBook(f); body.innerHTML = `<div class="row">${h.fieldHTML({ id: 'sh', label: 'Sheet', type: 'select', value: 0, options: wb.worksheets.map((w, i) => [i, w.name]) })}${h.fieldHTML({ id: 'hdr', label: 'First row is a header (JSON keys)', type: 'checkbox', value: true })}</div><div data-p style="margin-top:12px"></div><div class="row" style="margin-top:12px"><button class="btn pri" data-csv>Save CSV</button><button class="btn" data-json>Save JSON</button><button class="btn" data-allcsv>All sheets as CSV (.zip)</button><button class="btn" data-copy>Copy CSV</button></div>`;
        const rows = () => sheetRows(wb.worksheets[+h.$('#f-sh', body).value]).map(r => r.map(cellStr));
        const show = () => { const r = rows(); h.$('[data-p]', body).innerHTML = `<p class="muted">${r.length} rows × ${r[0]?.length || 0} columns${r.length > 100 ? ' · showing the first 100' : ''}</p>` + (r.length ? h.table(r.slice(1, 101), r[0]) : '<div class="empty">This sheet is empty.</div>'); };
        const json = r => { if (!h.$('#f-hdr', body).checked) return JSON.stringify(r, null, 2); const [hd, ...rest] = r; return JSON.stringify(rest.map(x => Object.fromEntries(hd.map((k, i) => [k || 'col' + (i + 1), numify(x[i] ?? '')]))), null, 2); };
        const nm = () => `${h.base(f.name)}-${wb.worksheets[+h.$('#f-sh', body).value].name}`.replace(/[\\/:*?"<>|]/g, ' ');
        h.$('#f-sh', body).onchange = show; h.$('[data-csv]', body).onclick = () => h.save(T.csv.toCSV(rows()), nm() + '.csv'); h.$('[data-json]', body).onclick = () => h.save(json(rows()), nm() + '.json'); h.$('[data-copy]', body).onclick = () => h.copy(T.csv.toCSV(rows()));
        h.$('[data-allcsv]', body).onclick = e => h.busy(e.target, () => h.saveZip(wb.worksheets.map(ws => ({ name: ws.name.replace(/[\\/:*?"<>|]/g, ' ') + '.csv', data: T.csv.toCSV(sheetRows(ws).map(r => r.map(cellStr))) })), h.base(f.name) + '-csv.zip'));
        show();
      } }) },
    { id: 'csv-to-excel', name: 'CSV to Excel', desc: 'Turn one or more CSV files (or pasted data) into a tidy .xlsx with a bold, frozen header and fitted columns.', kw: 'csv to excel xlsx convert spreadsheet tsv paste', accepts: ['csv'], ab: 'CX',
      run: root => { let files = []; const p = h.panel(root, `${h.fieldHTML({ id: 'txt', label: 'Paste CSV or tab-separated data (or add files above; each file becomes a sheet)', type: 'textarea', rows: 8, value: 'Name,Team,Start date,Salary\nAmara Okafor,Design,2023-04-03,72000\nLiam Chen,Engineering,2021-09-13,98000\nSofia Rossi,Marketing,2022-01-10,65000' })}<div class="row" style="margin-top:10px">${h.fieldHTML({ id: 'hdr', label: 'First row is a header', type: 'checkbox', value: true })}${h.fieldHTML({ id: 'num', label: 'Turn numbers into real numbers', type: 'checkbox', value: true })}</div><div class="files" data-f style="margin-top:10px"></div><div class="row" style="margin-top:12px"><button class="btn pri" data-go>Save as Excel (.xlsx)</button></div>`);
        root.insertBefore(h.drop(null, { accept: '.csv,.tsv,.txt,text/csv', multiple: true, small: true, label: 'Add CSV files', onFiles: fs => { files.push(...fs); h.$('[data-f]', p).innerHTML = files.map(f => `<div class="file"><span>${esc(f.name)}</span><span class="muted">${h.bytes(f.size)}</span></div>`).join(''); } }), p);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { await excel(); const v = h.readFields(p, [{ id: 'txt' }, { id: 'hdr', type: 'checkbox' }, { id: 'num', type: 'checkbox' }]); const wb = new ExcelJS.Workbook(), used = new Set(); const sources = files.length ? await Promise.all(files.map(async f => [h.base(f.name), await h.fileText(f)])) : [['Sheet1', v.txt]];
          for (const [name, text] of sources) { const rows = T.csv.parseCSV(text.replace(/\r/g, '')).filter(r => r.some(x => x !== '')); const ws = wb.addWorksheet(safeName(name, used)); rows.forEach(r => ws.addRow(v.num ? r.map(numify) : r)); if (v.hdr && rows.length) { ws.getRow(1).font = { bold: true }; ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } }; ws.views = [{ state: 'frozen', ySplit: 1 }]; ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: Math.max(1, rows[0].length) } }; } autoWidth(ws); }
          await saveBook(wb, files.length === 1 ? h.base(files[0].name) + '.xlsx' : files.length ? 'combined.xlsx' : 'data.xlsx'); }); } },
    // ----- any Office file -----
    { id: 'office-metadata', name: 'Office File Info & Privacy Cleaner', desc: 'See hidden author names, company, dates and comment authors in Word, PowerPoint and Excel files, and remove them.', kw: 'metadata author remove personal information docx pptx xlsx properties privacy clean anonymize', accepts: ['docx', 'pptx', 'xlsx'], ab: 'OM',
      run: root => oneFile(root, { accept: ACC.any, label: 'Choose a .docx, .pptx or .xlsx file', load: async (f, body) => {
        const pkg = await Pkg.open(f), k = kindOf(f.name) || 'docx'; const { props, people } = await readProps(pkg); const stats = await officeStats(pkg);
        body.innerHTML = h.stats(stats) + `<h2>Hidden properties</h2>${props.length ? h.table(props, ['Property', 'Value']) : '<p class="muted">No document properties found.</p>'}<h2>Names in comments & tracked changes</h2>${people.length ? `<p>${people.map(esc).join(', ')}</p>` : '<p class="muted">None found.</p>'}<div class="row" style="margin-top:12px">${h.fieldHTML({ id: 'a', label: 'Remove author, company, dates and custom properties', type: 'checkbox', value: true })}${h.fieldHTML({ id: 'b', label: 'Replace names in comments & changes with “Author”', type: 'checkbox', value: true })}${h.fieldHTML({ id: 'c', label: 'Also clear title, subject, keywords', type: 'checkbox' })}</div><div class="row" style="margin-top:12px"><button class="btn pri" data-go>Save cleaned copy</button></div><p class="muted">The text, slides and data themselves aren’t changed.</p>`;
        h.$('[data-go]', body).onclick = e => h.busy(e.target, async () => { const v = h.readFields(body, [{ id: 'a', type: 'checkbox' }, { id: 'b', type: 'checkbox' }, { id: 'c', type: 'checkbox' }]); const p2 = await Pkg.open(f); if (v.a || v.c) await cleanProps(p2, v.c); if (v.b) await anonymize(p2); await h.save(await p2.blob(k), h.base(f.name) + '-clean.' + h.ext(f.name)); });
      } }) },
    { id: 'office-images', name: 'Extract Images from Office Files', desc: 'Save every picture, video and audio clip inside a Word, PowerPoint or Excel file in one go.', kw: 'extract images pictures media docx pptx xlsx download photos', accepts: ['docx', 'pptx', 'xlsx'], ab: 'OI',
      run: root => oneFile(root, { accept: ACC.any, label: 'Choose a .docx, .pptx or .xlsx file', load: async (f, body) => {
        const pkg = await Pkg.open(f); const media = pkg.files().filter(p => /\/media\//.test(p)); if (!media.length) { body.innerHTML = '<div class="empty">No images or media in this file.</div>'; return; }
        const items = await Promise.all(media.map(async p => ({ name: p.split('/').pop(), data: await pkg.z.file(p).async('blob') })));
        let total = 0; const urls = []; body.innerHTML = `<div class="row"><button class="btn pri" data-z>Save all (.zip)</button><span class="muted">${items.length} files · ${h.bytes(items.reduce((a, b) => a + b.data.size, 0))}</span></div><div class="thumbs" data-t style="margin-top:12px"></div>`;
        const t = h.$('[data-t]', body);
        for (const it of items) { total += it.data.size; const isImg = /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(it.name); const card = h.div(`${isImg ? '' : `<div class="empty" style="min-height:80px;display:grid;place-items:center">${esc(h.ext(it.name).toUpperCase())}</div>`}<small style="display:block;margin-top:4px;word-break:break-all">${esc(it.name)} · ${h.bytes(it.data.size)}</small>`); if (isImg) { const im = new Image(); const u = URL.createObjectURL(new Blob([it.data], { type: /svg$/i.test(it.name) ? 'image/svg+xml' : '' })); urls.push(u); im.src = u; im.alt = it.name; im.style.cssText = 'width:100%;height:110px;object-fit:contain;background:var(--bg);border-radius:8px'; card.prepend(im); } card.appendChild(h.btn('Save', () => h.save(it.data, it.name))); t.appendChild(card); }
        T.onLeave(() => urls.forEach(u => URL.revokeObjectURL(u)));
        h.$('[data-z]', body).onclick = e => h.busy(e.target, () => h.saveZip(items, h.base(f.name) + '-media.zip'));
      } }) }
  ]);
})();
