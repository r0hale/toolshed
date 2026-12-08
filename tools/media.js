(function () {
  const h = T.h, esc = h.esc;
  let AC = null; const ac = () => { if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); return AC; };
  const decode = async f => { const buf = await h.fileBuf(f); return await new Promise((res, rej) => ac().decodeAudioData(buf, res, () => rej(new Error('This audio format cannot be decoded by your browser')))); };
  const toWav = (ab, from = 0, to = ab.duration, gain = 1, fadeIn = 0, fadeOut = 0) => {
    const sr = ab.sampleRate, ch = ab.numberOfChannels, s0 = Math.floor(from * sr), s1 = Math.floor(to * sr), n = Math.max(0, s1 - s0);
    const buf = new ArrayBuffer(44 + n * ch * 2), v = new DataView(buf); const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true); v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true); v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * ch * 2, true);
    const data = Array.from({ length: ch }, (_, c) => ab.getChannelData(c)); let o = 44; const fi = fadeIn * sr, fo = fadeOut * sr;
    for (let i = 0; i < n; i++) { let g = gain; if (i < fi) g *= i / fi; if (i > n - fo) g *= (n - i) / fo; for (let c = 0; c < ch; c++) { const x = Math.max(-1, Math.min(1, data[c][s0 + i] * g)); v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7FFF, true); o += 2; } }
    return new Blob([buf], { type: 'audio/wav' });
  };
  const waveform = (c, ab, sel) => { const x = c.getContext('2d'), W = c.width, H = c.height, d = ab.getChannelData(0), step = Math.ceil(d.length / W); x.fillStyle = '#17191d'; x.fillRect(0, 0, W, H); if (sel) { x.fillStyle = 'rgba(111,214,194,.18)'; x.fillRect(sel[0] / ab.duration * W, 0, (sel[1] - sel[0]) / ab.duration * W, H); } x.fillStyle = '#6fd6c2'; for (let i = 0; i < W; i++) { let mn = 1, mx = -1; for (let j = 0; j < step; j++) { const s = d[i * step + j] || 0; if (s < mn) mn = s; if (s > mx) mx = s; } x.fillRect(i, (1 + mn) * H / 2, 1, Math.max(1, (mx - mn) * H / 2)); } };
  const fmtT = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
  const needsDevice = (root, what) => { if (T.inClaude) h.panel(root, `<p class="err">${what} isn’t allowed inside the Claude preview. It works in the installed Toolshed app on your phone or computer.</p>`); };

  // Minimal GIF89a encoder (fixed 6x7x6 palette + ordered dither)
  const GIF = { pal: (() => { const p = []; for (let r = 0; r < 6; r++) for (let g = 0; g < 7; g++) for (let b = 0; b < 6; b++) p.push([r * 51, Math.round(g * 42.5), b * 51]); while (p.length < 256) p.push([0, 0, 0]); return p; })(),
    encode(frames, W, H, delayCs, loop = 0) {
      const out = []; const B = (...a) => out.push(...a); const S = s => [...s].forEach(c => out.push(c.charCodeAt(0))); const U16 = n => B(n & 255, n >> 8 & 255);
      S('GIF89a'); U16(W); U16(H); B(0xF7, 0, 0); this.pal.forEach(c => B(...c)); B(0x21, 0xFF, 11); S('NETSCAPE2.0'); B(3, 1); U16(loop); B(0);
      const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
      for (const fr of frames) {
        B(0x21, 0xF9, 4, 0, delayCs & 255, delayCs >> 8, 0, 0); B(0x2C); U16(0); U16(0); U16(W); U16(H); B(0);
        const idx = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, t = (bayer[(y & 3) * 4 + (x & 3)] / 16 - .5); const r = Math.min(5, Math.max(0, Math.round(fr[i] / 51 + t))), g = Math.min(6, Math.max(0, Math.round(fr[i + 1] / 42.5 + t))), b = Math.min(5, Math.max(0, Math.round(fr[i + 2] / 51 + t))); idx[y * W + x] = r * 42 + g * 6 + b; }
        // LZW
        const minCode = 8, clear = 256, eoi = 257; let codeSize = 9, dict = new Map(), next = 258; const bytes = []; let cur = 0, bits = 0; const emit = c => { cur |= c << bits; bits += codeSize; while (bits >= 8) { bytes.push(cur & 255); cur >>= 8; bits -= 8; } };
        emit(clear); let prefix = idx[0];
        for (let i = 1; i < idx.length; i++) { const k = idx[i], key = prefix * 256 + k; if (dict.has(key)) { prefix = dict.get(key); continue; } emit(prefix); if (next < 4096) { dict.set(key, next++); if (next > (1 << codeSize) && codeSize < 12) codeSize++; } else { emit(clear); dict = new Map(); next = 258; codeSize = 9; } prefix = k; }
        emit(prefix); emit(eoi); if (bits > 0) bytes.push(cur & 255);
        B(minCode); for (let i = 0; i < bytes.length; i += 255) { const chunk = bytes.slice(i, i + 255); B(chunk.length, ...chunk); } B(0);
      }
      B(0x3B); return new Blob([new Uint8Array(out)], { type: 'image/gif' });
    } };
  T.GIF = GIF;

  T.add('media', [
    { id: 'tone-generator', name: 'Tone Generator', desc: 'Play a pure tone at any frequency and waveform, or sweep across a range.', kw: 'frequency hz sine wave test speaker hearing beep',
      run: root => {
        let osc = null, g = null;
        const f = h.form(root, [{ id: 'f', label: 'Frequency (Hz)', type: 'number', value: 440, min: 1, max: 22000 }, { id: 'fr', label: 'Frequency slider', type: 'range', value: 440, min: 20, max: 2000 }, { id: 'w', label: 'Waveform', type: 'select', value: 'sine', options: ['sine', 'square', 'sawtooth', 'triangle'] }, { id: 'vol', label: 'Volume', type: 'range', value: 20 }, { id: 'sw', label: 'Sweep to (Hz, optional)', type: 'number', value: '' }, { id: 'dur', label: 'Sweep seconds', type: 'number', value: 10 }], (v, out, p) => {
          const ae = document.activeElement; if (ae && ae.id === 'f-fr') { h.$('#f-f', p).value = v.fr; v.f = v.fr; } else if (ae && ae.id === 'f-f') h.$('#f-fr', p).value = v.f;
          if (osc) { osc.frequency.setTargetAtTime(v.f, ac().currentTime, .01); osc.type = v.w; g.gain.setTargetAtTime(v.vol / 100 * .5, ac().currentTime, .02); }
          const notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']; const n = Math.round(12 * Math.log2(v.f / 440)) + 57;
          if (!h.$('[data-play]', out)) { out.innerHTML = `<div class="big" data-big></div><div class="row" style="margin-top:12px"><button class="btn pri" data-play>Play</button></div><p class="muted">Start with the volume low. Very high or low tones can be hard to hear but still loud.</p>`; h.$('[data-play]', out).onclick = e => { if (osc) { stop(); e.target.textContent = 'Play'; return; } const c = ac(); const v2 = f.values(); osc = c.createOscillator(); g = c.createGain(); osc.type = v2.w; osc.frequency.value = v2.f; g.gain.value = 0; g.gain.setTargetAtTime(v2.vol / 100 * .5, c.currentTime, .02); osc.connect(g); g.connect(c.destination); osc.start(); if (v2.sw > 0) osc.frequency.exponentialRampToValueAtTime(v2.sw, c.currentTime + Math.max(.5, v2.dur)); e.target.textContent = 'Stop'; }; }
          h.$('[data-big]', out).textContent = `${h.num(v.f, 1)} Hz · ${notes[((n % 12) + 12) % 12]}${Math.floor(n / 12)}`;
        });
        const stop = () => { if (osc) { g.gain.setTargetAtTime(0, ac().currentTime, .02); const o = osc; setTimeout(() => o.stop(), 100); osc = null; } }; T.onLeave(stop);
      } },
    { id: 'noise-generator', name: 'White, Pink & Brown Noise', desc: 'Calming background noise for focus or sleep, with an optional timer.', kw: 'white noise pink brown sleep focus sound ambient rain',
      run: root => {
        let src = null, g = null, tm = null;
        const make = (type, c) => { const len = c.sampleRate * 4, b = c.createBuffer(2, len, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; if (type === 'white') d[i] = w * .5; else if (type === 'pink') { b0 = .99886 * b0 + w * .0555179; b1 = .99332 * b1 + w * .0750759; b2 = .969 * b2 + w * .153852; b3 = .8665 * b3 + w * .3104856; b4 = .55 * b4 + w * .5329522; b5 = -.7616 * b5 - w * .016898; d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * .5362) * .11; b6 = w * .115926; } else { last = (last + .02 * w) / 1.02; d[i] = last * 3.5; } } } return b; };
        const stop = () => { if (src) { g.gain.setTargetAtTime(0, ac().currentTime, .3); const s = src; setTimeout(() => s.stop(), 1200); src = null; } clearTimeout(tm); };
        h.form(root, [{ id: 't', label: 'Noise', type: 'select', value: 'brown', options: [['white', 'White (bright, hiss)'], ['pink', 'Pink (balanced, rain)'], ['brown', 'Brown (deep, waterfall)']] }, { id: 'vol', label: 'Volume', type: 'range', value: 40 }, { id: 'min', label: 'Stop after (minutes, 0 = never)', type: 'number', value: 30 }], (v, out) => {
          if (g) g.gain.setTargetAtTime(v.vol / 100, ac().currentTime, .1);
          if (!h.$('button', out)) { out.innerHTML = '<button class="btn pri" style="min-width:160px">Play</button> <span class="muted" data-s></span>'; h.$('button', out).onclick = e => { if (src) { stop(); e.target.textContent = 'Play'; h.$('[data-s]', out).textContent = ''; return; } const c = ac(), vv = h.readFields(out.closest('.panel'), [{ id: 't', type: 'select' }, { id: 'vol', type: 'range' }, { id: 'min', type: 'number' }]); src = c.createBufferSource(); src.buffer = make(vv.t, c); src.loop = true; g = c.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(vv.vol / 100, c.currentTime, .4); src.connect(g); g.connect(c.destination); src.start(); e.target.textContent = 'Stop'; if (vv.min > 0) { tm = setTimeout(() => { stop(); e.target.textContent = 'Play'; }, vv.min * 60000); h.$('[data-s]', out).textContent = `Stops at ${new Date(Date.now() + vv.min * 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`; } }; }
          else if (src && document.activeElement && document.activeElement.id === 'f-t') { stop(); h.$('button', out).textContent = 'Play'; }
        });
        T.onLeave(stop);
      } },
    { id: 'metronome', name: 'Metronome', desc: 'Accurate metronome with accents, time signatures and tap tempo.', kw: 'bpm tempo beat music practice click tap',
      run: root => {
        let timer = null, next = 0, beat = 0, taps = [];
        const p = h.panel(root, `<div class="big" data-bpm style="text-align:center">100 BPM</div><div data-dots style="display:flex;gap:10px;justify-content:center;margin:16px 0"></div><div class="row">${h.fieldHTML({ id: 'bpm', label: 'Tempo', type: 'range', value: 100, min: 30, max: 260 })}${h.fieldHTML({ id: 'sig', label: 'Beats per bar', type: 'select', value: 4, options: [2, 3, 4, 5, 6, 7, 8, 12] })}${h.fieldHTML({ id: 'acc', label: 'Accent first beat', type: 'checkbox', value: true })}</div><div class="row" style="margin-top:12px;justify-content:center"><button class="btn" data-m>−5</button><button class="btn pri" data-go style="min-width:140px">Start</button><button class="btn" data-p>+5</button><button class="btn" data-tap>Tap tempo</button></div>`);
        const v = () => h.readFields(p, [{ id: 'bpm', type: 'range' }, { id: 'sig', type: 'select' }, { id: 'acc', type: 'checkbox' }]);
        const dots = () => { const n = +v().sig; h.$('[data-dots]', p).innerHTML = Array.from({ length: n }, (_, i) => `<span style="width:22px;height:22px;border-radius:50%;background:var(--s3);transition:background .05s" data-d="${i}"></span>`).join(''); };
        const click = (t, accent) => { const c = ac(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = accent ? 1600 : 1000; g.gain.setValueAtTime(.5, t); g.gain.exponentialRampToValueAtTime(.001, t + .05); o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + .06); };
        const sched = () => { const c = ac(), vv = v(); while (next < c.currentTime + .1) { const b = beat % +vv.sig; click(next, vv.acc && b === 0); const delay = Math.max(0, (next - c.currentTime) * 1000); setTimeout(() => h.$$('[data-d]', p).forEach((d, i) => d.style.background = i === b ? (b === 0 && vv.acc ? 'var(--acc)' : 'var(--ink2)') : 'var(--s3)'), delay); next += 60 / vv.bpm; beat++; } };
        const show = () => h.$('[data-bpm]', p).textContent = v().bpm + ' BPM';
        p.addEventListener('input', () => { show(); dots(); });
        h.$('[data-go]', p).onclick = e => { if (timer) { clearInterval(timer); timer = null; e.target.textContent = 'Start'; return; } next = ac().currentTime + .05; beat = 0; timer = setInterval(sched, 25); e.target.textContent = 'Stop'; };
        const nudge = d => { const r = h.$('#f-bpm', p); r.value = +r.value + d; show(); }; h.$('[data-m]', p).onclick = () => nudge(-5); h.$('[data-p]', p).onclick = () => nudge(5);
        h.$('[data-tap]', p).onclick = () => { const t = performance.now(); taps = taps.filter(x => t - x < 3000); taps.push(t); if (taps.length > 1) { const avg = (taps[taps.length - 1] - taps[0]) / (taps.length - 1); h.$('#f-bpm', p).value = Math.round(60000 / avg); show(); } };
        dots(); T.onLeave(() => clearInterval(timer));
      } },
    { id: 'audio-trimmer', name: 'Audio Trimmer & Fader', desc: 'Cut a section from any audio file, add fades and volume, and save it as WAV.', kw: 'cut trim audio mp3 wav clip ringtone fade', accepts: ['audio', 'video'],
      run: root => {
        let ab = null, name = 'audio', src = null;
        const p = h.panel(root, `<canvas width="1200" height="160" style="width:100%;height:120px;border-radius:9px;display:block;touch-action:none;cursor:crosshair" data-w></canvas><p class="muted">Drag across the waveform to choose the part to keep.</p><div class="row">${h.fieldHTML({ id: 's', label: 'Start (s)', type: 'number', value: 0, step: .01 })}${h.fieldHTML({ id: 'e', label: 'End (s)', type: 'number', value: 0, step: .01 })}${h.fieldHTML({ id: 'fi', label: 'Fade in (s)', type: 'number', value: 0, step: .1 })}${h.fieldHTML({ id: 'fo', label: 'Fade out (s)', type: 'number', value: 1, step: .1 })}${h.fieldHTML({ id: 'g', label: 'Volume %', type: 'number', value: 100 })}</div><div class="row" style="margin-top:12px"><button class="btn" data-play disabled>Play selection</button><button class="btn pri" data-save disabled>Save as WAV</button><span class="muted" data-i></span></div>`);
        const c = h.$('[data-w]', p); const sel = () => { const v = h.readFields(p, [{ id: 's', type: 'number' }, { id: 'e', type: 'number' }]); return [Math.max(0, v.s), Math.min(ab.duration, v.e)]; };
        const draw = () => { if (ab) { waveform(c, ab, sel()); const [a, b] = sel(); h.$('[data-i]', p).textContent = `${fmtT(a)} → ${fmtT(b)} (${(b - a).toFixed(2)} s of ${ab.duration.toFixed(2)} s)`; } };
        p.addEventListener('input', draw); let x0 = null;
        const tAt = e => { const r = c.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * ab.duration; };
        c.onpointerdown = e => { if (!ab) return; c.setPointerCapture(e.pointerId); x0 = tAt(e); };
        c.onpointermove = e => { if (x0 == null) return; const t = tAt(e); h.$('#f-s', p).value = Math.min(x0, t).toFixed(2); h.$('#f-e', p).value = Math.max(x0, t).toFixed(2); draw(); };
        c.onpointerup = () => x0 = null;
        root.insertBefore(h.drop(null, { accept: 'audio/*,video/*', onFiles: async ([f]) => { name = h.base(f.name); h.$('[data-i]', p).textContent = 'Decoding…'; ab = await decode(f); h.$('#f-e', p).value = ab.duration.toFixed(2); h.$('[data-play]', p).disabled = h.$('[data-save]', p).disabled = false; draw(); } }), p);
        h.$('[data-play]', p).onclick = e => { if (src) { src.stop(); src = null; e.target.textContent = 'Play selection'; return; } const [a, b] = sel(); src = ac().createBufferSource(); src.buffer = ab; src.connect(ac().destination); src.start(0, a, b - a); src.onended = () => { src = null; e.target.textContent = 'Play selection'; }; e.target.textContent = 'Stop'; };
        h.$('[data-save]', p).onclick = () => { const [a, b] = sel(); const v = h.readFields(p, [{ id: 'fi', type: 'number' }, { id: 'fo', type: 'number' }, { id: 'g', type: 'number' }]); h.save(toWav(ab, a, b, (v.g || 100) / 100, v.fi, v.fo), name + '-trim.wav'); };
        T.onLeave(() => { if (src) src.stop(); });
      } },
    { id: 'audio-info', name: 'Audio Info & Loudness', desc: 'See an audio file’s length, sample rate, channels, peak and loudness, with its waveform.', kw: 'audio duration sample rate bitrate loudness peak rms analyze', accepts: ['audio'],
      run: root => {
        const p = h.panel(root, '<div class="muted">Add an audio file.</div>');
        root.insertBefore(h.drop(null, { accept: 'audio/*,video/*', onFiles: async ([f]) => { p.textContent = 'Analysing…'; const ab = await decode(f); let peak = 0, sum = 0, n = 0; for (let c = 0; c < ab.numberOfChannels; c++) { const d = ab.getChannelData(c); for (let i = 0; i < d.length; i += 2) { const a = Math.abs(d[i]); if (a > peak) peak = a; sum += d[i] * d[i]; n++; } } const rms = Math.sqrt(sum / n); const db = x => x > 0 ? (20 * Math.log10(x)).toFixed(1) + ' dBFS' : '-∞'; p.innerHTML = h.stats([['Duration', fmtT(ab.duration)], ['Sample rate', ab.sampleRate.toLocaleString() + ' Hz'], ['Channels', ab.numberOfChannels === 1 ? 'Mono' : ab.numberOfChannels === 2 ? 'Stereo' : ab.numberOfChannels], ['File size', h.bytes(f.size)], ['Avg bitrate', Math.round(f.size * 8 / ab.duration / 1000) + ' kbps'], ['Peak', db(peak)], ['RMS loudness', db(rms)], ['Headroom', peak > 0 ? (-20 * Math.log10(peak)).toFixed(1) + ' dB' : '-']]) + (peak >= .999 ? '<p class="err">The audio reaches full scale and may be clipping.</p>' : ''); const c = h.canvas(1200, 160); c.style.cssText = 'width:100%;height:120px;border-radius:9px;margin-top:12px'; waveform(c, ab); p.appendChild(c); } }), p);
      } },
    { id: 'audio-converter', name: 'Audio to WAV / Boost / Speed', desc: 'Convert audio to WAV, make it louder or quieter, normalise it, or change its speed.', kw: 'convert mp3 to wav normalize louder volume boost speed up slow down', accepts: ['audio', 'video'],
      run: root => {
        let ab = null, name = 'audio';
        const fields = [{ id: 'norm', label: 'Normalise to peak', type: 'checkbox', value: true }, { id: 'g', label: 'Extra volume %', type: 'number', value: 100 }, { id: 'sp', label: 'Speed', type: 'select', value: 1, options: [[0.5, '0.5×'], [0.75, '0.75×'], [1, '1× (unchanged)'], [1.25, '1.25×'], [1.5, '1.5×'], [2, '2×']] }, { id: 'mono', label: 'Mix to mono', type: 'checkbox' }];
        const p = h.panel(root, `<div class="muted" data-i>Add an audio or video file.</div><div class="row" style="margin-top:12px">${fields.map(h.fieldHTML).join('')}<button class="btn pri" data-go disabled>Convert and save WAV</button></div><p class="muted">Speed change also changes pitch (like a record).</p>`);
        root.insertBefore(h.drop(null, { accept: 'audio/*,video/*', onFiles: async ([f]) => { name = h.base(f.name); ab = await decode(f); h.$('[data-i]', p).innerHTML = `<b>${esc(f.name)}</b> · ${fmtT(ab.duration)}`; h.$('[data-go]', p).disabled = false; } }), p);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { const v = h.readFields(p, fields); const sp = +v.sp, ch = v.mono ? 1 : ab.numberOfChannels; const off = new OfflineAudioContext(ch, Math.ceil(ab.length / sp), ab.sampleRate); const s = off.createBufferSource(); s.buffer = ab; s.playbackRate.value = sp; s.connect(off.destination); s.start(); const r = await off.startRendering(); let peak = 0; for (let c = 0; c < r.numberOfChannels; c++) { const d = r.getChannelData(c); for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i])); } const g = (v.norm && peak > 0 ? .98 / peak : 1) * (v.g || 100) / 100; h.save(toWav(r, 0, r.duration, g), `${name}${sp !== 1 ? '-' + sp + 'x' : ''}.wav`); });
      } },
    { id: 'voice-recorder', name: 'Voice Recorder', desc: 'Record your voice or a meeting with the microphone and save it. Recordings are never uploaded.', kw: 'record microphone voice memo audio dictaphone',
      run: root => {
        needsDevice(root, 'The microphone');
        let rec = null, chunks = [], stream = null, t0 = 0, iv = null;
        const p = h.panel(root, `<div class="big" data-t style="text-align:center">0:00</div><canvas width="600" height="60" style="width:100%;height:60px;margin:10px 0;border-radius:8px;background:var(--bg)" data-l></canvas><div class="row" style="justify-content:center"><button class="btn pri" data-r style="min-width:160px">Start recording</button></div><div class="files" style="margin-top:14px"></div>`);
        const stopAll = () => { if (rec && rec.state !== 'inactive') rec.stop(); if (stream) stream.getTracks().forEach(t => t.stop()); clearInterval(iv); };
        h.$('[data-r]', p).onclick = async e => {
          if (rec && rec.state === 'recording') { rec.stop(); return; }
          try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (er) { h.toast('Microphone access was blocked'); return; }
          const c = ac(), an = c.createAnalyser(); c.createMediaStreamSource(stream).connect(an); const buf = new Uint8Array(an.fftSize); const lv = h.$('[data-l]', p).getContext('2d');
          rec = new MediaRecorder(stream); chunks = []; rec.ondataavailable = d => chunks.push(d.data);
          rec.onstop = () => { clearInterval(iv); stream.getTracks().forEach(t => t.stop()); const type = rec.mimeType || 'audio/webm'; const blob = new Blob(chunks, { type }); const ext = /mp4/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : 'webm'; const nm = `recording-${new Date().toLocaleTimeString().replace(/\W/g, '-')}.${ext}`; const row = h.div(`<span>${nm}</span><span class="muted">${h.bytes(blob.size)}</span>`, 'file'); const au = document.createElement('audio'); au.controls = true; au.src = URL.createObjectURL(blob); au.style.maxWidth = '220px'; row.insertBefore(au, row.children[1]); row.appendChild(h.btn('Save', () => h.save(blob, nm))); h.$('.files', p).prepend(row); e.target.textContent = 'Start recording'; e.target.classList.add('pri'); };
          rec.start(); t0 = Date.now(); e.target.textContent = 'Stop'; e.target.classList.remove('pri');
          iv = setInterval(() => { const s = (Date.now() - t0) / 1000; h.$('[data-t]', p).textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; an.getByteTimeDomainData(buf); let m = 0; buf.forEach(b => m = Math.max(m, Math.abs(b - 128))); lv.fillStyle = '#0f1013'; lv.fillRect(0, 0, 600, 60); lv.fillStyle = '#6fd6c2'; lv.fillRect(0, 20, m / 128 * 600, 20); }, 60);
        };
        T.onLeave(stopAll);
      } },
    { id: 'screen-recorder', name: 'Screen Recorder', desc: 'Record your screen, a window or a tab (with audio where supported) and save the video.', kw: 'screen capture record video tutorial screencast',
      run: root => {
        needsDevice(root, 'Screen recording');
        let rec = null, stream = null;
        const p = h.panel(root, `<div class="row"><label class="f ck"><input type="checkbox" id="mic"><span>Include microphone</span></label><button class="btn pri" data-r>Choose screen and record</button></div><p class="muted">Screen recording works on desktop browsers; most phones don’t allow it in browsers.</p><div data-o style="margin-top:12px"></div>`);
        h.$('[data-r]', p).onclick = async e => {
          if (rec && rec.state === 'recording') { rec.stop(); return; }
          if (!navigator.mediaDevices?.getDisplayMedia) { h.toast('Screen recording is not supported here'); return; }
          try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true }); if (h.$('#mic', p).checked) { const m = await navigator.mediaDevices.getUserMedia({ audio: true }); m.getAudioTracks().forEach(t => stream.addTrack(t)); } } catch (er) { return; }
          const chunks = []; const type = ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t)); rec = new MediaRecorder(stream, type ? { mimeType: type } : {}); rec.ondataavailable = d => chunks.push(d.data);
          rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); const blob = new Blob(chunks, { type: rec.mimeType }); const ext = /mp4/.test(rec.mimeType) ? 'mp4' : 'webm'; const v = document.createElement('video'); v.controls = true; v.src = URL.createObjectURL(blob); v.className = 'preview'; const o = h.$('[data-o]', p); o.innerHTML = `<p>${h.bytes(blob.size)}</p>`; o.appendChild(v); o.appendChild(h.btn('Save video', () => h.save(blob, `screen-${Date.now()}.${ext}`), true)); e.target.textContent = 'Choose screen and record'; };
          stream.getVideoTracks()[0].onended = () => rec.state === 'recording' && rec.stop();
          rec.start(1000); e.target.textContent = 'Stop recording';
        };
        T.onLeave(() => { if (rec && rec.state === 'recording') rec.stop(); });
      } },
    { id: 'video-frames', name: 'Video Frame Grabber', desc: 'Pick the exact frame from a video and save it as an image, or grab frames at intervals.', kw: 'screenshot video still frame extract thumbnail capture', accepts: ['video'],
      run: root => {
        let vid = null, name = 'video';
        const p = h.panel(root, `<div data-v class="muted">Add a video (MP4, WebM, MOV).</div><div class="row" style="margin-top:12px"><button class="btn" data-b>−1 frame</button><button class="btn" data-f>+1 frame</button><button class="btn pri" data-g disabled>Save this frame (PNG)</button>${h.fieldHTML({ id: 'iv', label: 'Every N seconds', type: 'number', value: 2 })}<button class="btn" data-all disabled>Save frames as ZIP</button></div>`);
        const grab = () => { const c = h.canvas(vid.videoWidth, vid.videoHeight); c.getContext('2d').drawImage(vid, 0, 0); return c; };
        const seek = t => new Promise(r => { vid.onseeked = () => r(); vid.currentTime = t; });
        root.insertBefore(h.drop(null, { accept: 'video/*', onFiles: ([f]) => { name = h.base(f.name); vid = document.createElement('video'); vid.src = URL.createObjectURL(f); vid.controls = true; vid.playsInline = true; vid.muted = true; vid.className = 'preview'; vid.preload = 'auto'; const box = h.$('[data-v]', p); box.innerHTML = ''; box.appendChild(vid); vid.onloadeddata = () => h.$('[data-g]', p).disabled = h.$('[data-all]', p).disabled = false; } }), p);
        h.$('[data-b]', p).onclick = () => { vid.pause(); vid.currentTime = Math.max(0, vid.currentTime - 1 / 30); }; h.$('[data-f]', p).onclick = () => { vid.pause(); vid.currentTime += 1 / 30; };
        h.$('[data-g]', p).onclick = async () => h.save(await h.toBlob(grab()), `${name}-${vid.currentTime.toFixed(2)}s.png`);
        h.$('[data-all]', p).onclick = e => h.busy(e.target, async () => { const step = Math.max(.1, +h.$('#f-iv', p).value || 2); const out = []; vid.pause(); for (let t = 0; t < vid.duration && out.length < 300; t += step) { await seek(t); out.push({ name: `${name}-${t.toFixed(1).padStart(6, '0')}s.jpg`, data: await h.toBlob(grab(), 'image/jpeg', .9) }); } await h.saveZip(out, name + '-frames.zip'); });
      } },
    { id: 'video-to-gif', name: 'Video to GIF', desc: 'Turn a short clip from a video into an animated GIF.', kw: 'gif maker animated video convert clip meme', accepts: ['video'],
      run: root => {
        let vid = null, name = 'clip';
        const fields = [{ id: 's', label: 'Start (s)', type: 'number', value: 0, step: .1 }, { id: 'd', label: 'Length (s, max 15)', type: 'number', value: 3, step: .1 }, { id: 'w', label: 'Width px', type: 'number', value: 360 }, { id: 'fps', label: 'Frames per second', type: 'select', value: 10, options: [5, 8, 10, 12, 15] }];
        const p = h.panel(root, `<div data-v class="muted">Add a video.</div><div class="row" style="margin-top:12px">${fields.map(h.fieldHTML).join('')}<button class="btn" data-now disabled>Start at current time</button><button class="btn pri" data-go disabled>Make GIF</button></div><div data-o style="margin-top:12px"></div>`);
        const seek = t => new Promise(r => { vid.onseeked = () => r(); vid.currentTime = t; });
        root.insertBefore(h.drop(null, { accept: 'video/*', onFiles: ([f]) => { name = h.base(f.name); vid = document.createElement('video'); vid.src = URL.createObjectURL(f); vid.controls = true; vid.muted = true; vid.playsInline = true; vid.className = 'preview'; const box = h.$('[data-v]', p); box.innerHTML = ''; box.appendChild(vid); vid.onloadeddata = () => h.$('[data-go]', p).disabled = h.$('[data-now]', p).disabled = false; } }), p);
        h.$('[data-now]', p).onclick = () => h.$('#f-s', p).value = vid.currentTime.toFixed(1);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { const v = h.readFields(p, fields); const W = Math.max(40, Math.min(800, v.w | 0)), H = Math.round(W * vid.videoHeight / vid.videoWidth); const fps = +v.fps, n = Math.min(Math.round(Math.min(15, v.d) * fps), 225); const c = h.canvas(W, H), x = c.getContext('2d', { willReadFrequently: true }); const frames = []; vid.pause(); for (let i = 0; i < n; i++) { await seek(v.s + i / fps); x.drawImage(vid, 0, 0, W, H); frames.push(x.getImageData(0, 0, W, H).data); e.target.textContent = `Frame ${i + 1}/${n}`; await new Promise(r => setTimeout(r, 0)); } const gif = GIF.encode(frames, W, H, Math.round(100 / fps)); const o = h.$('[data-o]', p); o.innerHTML = `<p>${W}×${H} · ${n} frames · ${h.bytes(gif.size)}</p>`; const img = await h.img(gif); img.className = 'preview'; o.appendChild(img); o.appendChild(h.btn('Save GIF', () => h.save(gif, name + '.gif'), true)); });
      } },
    { id: 'images-to-gif', name: 'Images to GIF', desc: 'Combine photos or drawings into an animated GIF slideshow.', kw: 'gif animation slideshow frames animated', accepts: ['image'],
      run: root => {
        let imgs = [];
        const fields = [{ id: 'w', label: 'Width px', type: 'number', value: 480 }, { id: 'ms', label: 'Each frame (ms)', type: 'number', value: 500 }, { id: 'fit', label: 'Crop to fill', type: 'checkbox', value: true }, { id: 'bg', label: 'Background', type: 'color', value: '#ffffff' }];
        const p = h.panel(root, `<div class="thumbs" data-t></div><div class="row" style="margin-top:12px">${fields.map(h.fieldHTML).join('')}<button class="btn pri" data-go disabled>Make GIF</button></div><div data-o style="margin-top:12px"></div>`);
        root.insertBefore(h.drop(null, { accept: 'image/*', multiple: true, label: 'Choose images in order', onFiles: async fs => { imgs = await Promise.all(fs.map(f => h.img(f))); const t = h.$('[data-t]', p); t.innerHTML = ''; imgs.forEach((im, i) => { const f = document.createElement('figure'); const c = im.cloneNode(); f.appendChild(c); f.insertAdjacentHTML('beforeend', i + 1); t.appendChild(f); }); h.$('[data-go]', p).disabled = imgs.length < 2; } }), p);
        h.$('[data-go]', p).onclick = e => h.busy(e.target, async () => { const v = h.readFields(p, fields); const W = Math.max(40, Math.min(800, v.w | 0)), H = Math.round(W * imgs[0].naturalHeight / imgs[0].naturalWidth); const c = h.canvas(W, H), x = c.getContext('2d', { willReadFrequently: true }); const frames = imgs.map(im => { x.fillStyle = v.bg; x.fillRect(0, 0, W, H); const s = (v.fit ? Math.max : Math.min)(W / im.naturalWidth, H / im.naturalHeight); const w = im.naturalWidth * s, hh = im.naturalHeight * s; x.drawImage(im, (W - w) / 2, (H - hh) / 2, w, hh); return x.getImageData(0, 0, W, H).data; }); const gif = GIF.encode(frames, W, H, Math.round((v.ms || 500) / 10)); const o = h.$('[data-o]', p); o.innerHTML = `<p>${h.bytes(gif.size)}</p>`; const img = await h.img(gif); img.className = 'preview'; o.appendChild(img); o.appendChild(h.btn('Save GIF', () => h.save(gif, 'animation.gif'), true)); });
      } },
    { id: 'tuner', name: 'Instrument Tuner', desc: 'Tune a guitar, ukulele, violin or voice with your microphone.', kw: 'guitar tuner pitch detect ukulele chromatic note',
      run: root => {
        needsDevice(root, 'The microphone');
        let stream = null, raf = 0;
        const N = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
        const p = h.panel(root, `<div style="text-align:center"><div class="big" data-n style="font-size:72px">–</div><div class="muted" data-f>Press start and play a note</div><div style="position:relative;height:16px;background:var(--s3);border-radius:8px;margin:18px auto;max-width:420px"><div style="position:absolute;left:50%;top:-4px;bottom:-4px;width:2px;background:var(--ink)"></div><div data-m style="position:absolute;top:2px;width:12px;height:12px;border-radius:50%;background:var(--acc);left:calc(50% - 6px);transition:left .1s"></div></div><div class="muted">Guitar: E2 A2 D3 G3 B3 E4 · Ukulele: G4 C4 E4 A4</div><button class="btn pri" data-go style="margin-top:14px">Start tuner</button></div>`);
        const ac2 = (buf, sr) => { let rms = 0; for (const x of buf) rms += x * x; if (Math.sqrt(rms / buf.length) < .01) return -1; let best = -1, bc = 0; const SIZE = buf.length; for (let o = Math.floor(sr / 1200); o < Math.floor(sr / 60); o++) { let c = 0; for (let i = 0; i < SIZE - o; i++) c += buf[i] * buf[i + o]; c /= SIZE - o; if (c > bc) { bc = c; best = o; } } return best > 0 ? sr / best : -1; };
        h.$('[data-go]', p).onclick = async e => {
          if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; cancelAnimationFrame(raf); e.target.textContent = 'Start tuner'; return; }
          try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch (er) { h.toast('Microphone access was blocked'); return; }
          const c = ac(), an = c.createAnalyser(); an.fftSize = 4096; c.createMediaStreamSource(stream).connect(an); const buf = new Float32Array(an.fftSize); e.target.textContent = 'Stop';
          const loop = () => { an.getFloatTimeDomainData(buf); const f = ac2(buf, c.sampleRate); if (f > 0) { const n = 12 * Math.log2(f / 440) + 69, r = Math.round(n), cents = Math.round((n - r) * 100); h.$('[data-n]', p).textContent = N[r % 12] + (Math.floor(r / 12) - 1); h.$('[data-n]', p).style.color = Math.abs(cents) < 5 ? 'var(--good)' : 'var(--ink)'; h.$('[data-f]', p).textContent = `${f.toFixed(1)} Hz · ${cents > 0 ? '+' : ''}${cents} cents ${Math.abs(cents) < 5 ? '(in tune)' : cents > 0 ? '(sharp)' : '(flat)'}`; h.$('[data-m]', p).style.left = `calc(${50 + cents}% - 6px)`; } raf = requestAnimationFrame(loop); }; loop();
        };
        T.onLeave(() => { if (stream) stream.getTracks().forEach(t => t.stop()); cancelAnimationFrame(raf); });
      } },
    { id: 'sound-meter', name: 'Sound Level Meter', desc: 'See roughly how loud your surroundings are using the microphone.', kw: 'decibel db noise level meter loud',
      run: root => {
        needsDevice(root, 'The microphone');
        let stream = null, raf = 0, max = 0;
        const p = h.panel(root, `<div style="text-align:center"><div class="big" data-v style="font-size:64px">– dB</div><div class="muted" data-d></div><div style="height:18px;background:var(--s3);border-radius:9px;overflow:hidden;margin:16px auto;max-width:480px"><div data-b style="height:100%;width:0;background:linear-gradient(90deg,#7fdca0,#ffd166 60%,#ff8f87)"></div></div><button class="btn pri" data-go>Start</button><p class="muted">Phone microphones are not calibrated, so readings are approximate (±10 dB).</p></div>`);
        const label = d => d < 40 ? 'Quiet room' : d < 55 ? 'Normal conversation' : d < 70 ? 'Busy office or restaurant' : d < 85 ? 'Heavy traffic' : 'Loud: limit exposure';
        h.$('[data-go]', p).onclick = async e => { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; cancelAnimationFrame(raf); e.target.textContent = 'Start'; return; } try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } catch (er) { h.toast('Microphone access was blocked'); return; } const c = ac(), an = c.createAnalyser(); an.fftSize = 2048; c.createMediaStreamSource(stream).connect(an); const buf = new Float32Array(an.fftSize); e.target.textContent = 'Stop'; max = 0; let sm = 0; const loop = () => { an.getFloatTimeDomainData(buf); let s = 0; for (const x of buf) s += x * x; const db = Math.max(0, 20 * Math.log10(Math.sqrt(s / buf.length)) + 94); sm = sm * .85 + db * .15; max = Math.max(max, sm); h.$('[data-v]', p).textContent = Math.round(sm) + ' dB'; h.$('[data-d]', p).textContent = `${label(sm)} · peak ${Math.round(max)} dB`; h.$('[data-b]', p).style.width = Math.min(100, sm / 1.2) + '%'; raf = requestAnimationFrame(loop); }; loop(); };
        T.onLeave(() => { if (stream) stream.getTracks().forEach(t => t.stop()); cancelAnimationFrame(raf); });
      } },
    { id: 'text-to-speech', name: 'Text to Speech', desc: 'Have text read aloud using voices built into your device (on-device voices only).', kw: 'read aloud speak tts voice speech narrate',
      run: root => {
        const p = h.panel(root, `${h.fieldHTML({ id: 't', label: 'Text', type: 'textarea', prose: true, value: 'Hello! This is Toolshed reading your text aloud, using a voice built into this device.' })}<div class="row" style="margin-top:10px"><label class="f"><span>Voice</span><select id="vo"></select></label>${h.fieldHTML({ id: 'r', label: 'Speed', type: 'range', value: 1, min: .5, max: 2, step: .1 })}${h.fieldHTML({ id: 'pi', label: 'Pitch', type: 'range', value: 1, min: .5, max: 2, step: .1 })}</div><div class="row" style="margin-top:12px"><button class="btn pri" data-go>Speak</button><button class="btn" data-pa>Pause / resume</button><button class="btn" data-st>Stop</button></div><p class="muted" data-n></p>`);
        if (!('speechSynthesis' in window)) { h.$('[data-n]', p).textContent = 'Speech is not supported in this browser.'; return; }
        let voices = [];
        const load = () => { voices = speechSynthesis.getVoices().filter(v => v.localService); h.$('#vo', p).innerHTML = voices.map((v, i) => `<option value="${i}"${v.default ? ' selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join(''); h.$('[data-n]', p).textContent = voices.length ? `${voices.length} on-device voices. Online voices are hidden so your text stays private.` : 'No on-device voices found on this device.'; };
        load(); speechSynthesis.onvoiceschanged = load;
        h.$('[data-go]', p).onclick = () => { speechSynthesis.cancel(); const v = h.readFields(p, [{ id: 't' }, { id: 'r', type: 'range' }, { id: 'pi', type: 'range' }]); const u = new SpeechSynthesisUtterance(v.t); const vo = voices[+h.$('#vo', p).value]; if (!vo) { h.toast('No on-device voice available'); return; } u.voice = vo; u.rate = v.r; u.pitch = v.pi; speechSynthesis.speak(u); };
        h.$('[data-pa]', p).onclick = () => speechSynthesis.paused ? speechSynthesis.resume() : speechSynthesis.pause(); h.$('[data-st]', p).onclick = () => speechSynthesis.cancel();
        T.onLeave(() => speechSynthesis.cancel());
      } },
    { id: 'video-info', name: 'Video Info', desc: 'Check a video’s resolution, length, aspect ratio and file size, and preview it.', kw: 'video resolution duration details mp4 metadata', accepts: ['video'],
      run: root => {
        const p = h.panel(root, '<div class="muted">Add a video.</div>');
        root.insertBefore(h.drop(null, { accept: 'video/*', onFiles: ([f]) => { const v = document.createElement('video'); v.src = URL.createObjectURL(f); v.controls = true; v.className = 'preview'; v.preload = 'metadata'; v.onloadedmetadata = () => { const g = (a, b) => b ? g(b, a % b) : a, d = g(v.videoWidth, v.videoHeight) || 1; p.innerHTML = h.stats([['Resolution', `${v.videoWidth} × ${v.videoHeight}`], ['Quality', v.videoHeight >= 2160 ? '4K' : v.videoHeight >= 1440 ? '1440p' : v.videoHeight >= 1080 ? '1080p' : v.videoHeight >= 720 ? '720p' : v.videoHeight + 'p'], ['Aspect', `${v.videoWidth / d}:${v.videoHeight / d}`], ['Duration', fmtT(v.duration)], ['File size', h.bytes(f.size)], ['Avg bitrate', h.num(f.size * 8 / v.duration / 1e6, 2) + ' Mbps'], ['Type', f.type || h.ext(f.name)]]); p.appendChild(v); }; v.onerror = () => p.innerHTML = '<p class="err">This browser cannot read that video format.</p>'; } }), p);
      } }
  ]);
})();
