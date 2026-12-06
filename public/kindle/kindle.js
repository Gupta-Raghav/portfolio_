(() => {
  const W = 600, H = 800, LEVELS = 16;
  const $ = (id) => document.getElementById(id);
  const drop = $('drop'), file = $('file'), editor = $('editor'), canvas = $('preview'), msg = $('msg');
  const keyInput = $('key'), remember = $('remember');
  const state = { img: null, rot: 0, flip: false };

  const saved = localStorage.getItem('kindleUploadKey');
  if (saved) { keyInput.value = saved; remember.checked = true; }

  drop.onclick = () => file.click();
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') file.click(); };
  file.onchange = () => file.files[0] && load(file.files[0]);
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); };
  document.onpaste = (e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) load(f); };

  $('rotL').onclick = () => { state.rot = (state.rot + 270) % 360; render(); };
  $('rotR').onclick = () => { state.rot = (state.rot + 90) % 360; render(); };
  $('rot180').onclick = () => { state.rot = (state.rot + 180) % 360; render(); };
  $('flip').onclick = () => { state.flip = !state.flip; render(); };
  document.querySelectorAll('input[name=mode]').forEach((r) => (r.onchange = render));
  $('contrast').onchange = render;
  $('bright').oninput = render;
  $('cont').oninput = render;
  $('resetTone').onclick = () => { $('bright').value = 15; $('cont').value = 10; render(); };
  $('sendBtn').onclick = send;

  function load(f) {
    if (!f.type.startsWith('image/')) { msg.textContent = 'That is not an image.'; return; }
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => { state.img = img; state.rot = 0; state.flip = false; editor.hidden = false; msg.textContent = ''; render(); URL.revokeObjectURL(url); };
    img.onerror = () => { msg.textContent = 'Could not read that image.'; URL.revokeObjectURL(url); };
    img.src = url;
  }

  function render() {
    if (!state.img) return;
    const mode = document.querySelector('input[name=mode]:checked').value;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);

    const iw = state.img.naturalWidth, ih = state.img.naturalHeight;
    const sideways = state.rot % 180 !== 0;
    const rw = sideways ? ih : iw, rh = sideways ? iw : ih; // size after rotation
    const scale = mode === 'fit' ? Math.min(W / rw, H / rh) : Math.max(W / rw, H / rh);

    ctx.translate(W / 2, H / 2);
    ctx.rotate((state.rot * Math.PI) / 180);
    if (state.flip) ctx.scale(-1, 1);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(state.img, (-iw * scale) / 2, (-ih * scale) / 2, iw * scale, ih * scale);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const data = ctx.getImageData(0, 0, W, H);
    toKindleGray(data.data, $('contrast').checked, +$('bright').value, +$('cont').value);
    ctx.putImageData(data, 0, 0);
  }

  // Luma, optional 1% contrast stretch, then Floyd-Steinberg dither to 16 gray levels.
  // Brightness is a gamma lift (e-ink renders midtones darker than a monitor); contrast pivots around mid-gray.
  function toKindleGray(px, stretch, bright, cont) {
    const n = W * H, g = new Float32Array(n);
    for (let i = 0; i < n; i++) g[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    if (stretch) {
      const hist = new Uint32Array(256);
      for (let i = 0; i < n; i++) hist[g[i] | 0]++;
      let lo = 0, hi = 255, acc = 0;
      const cut = n * 0.01;
      while (lo < 255 && (acc += hist[lo]) < cut) lo++;
      acc = 0;
      while (hi > 0 && (acc += hist[hi]) < cut) hi--;
      if (hi > lo) for (let i = 0; i < n; i++) g[i] = ((g[i] - lo) * 255) / (hi - lo);
    }
    const gamma = 1 - bright / 100, k = 1 + cont / 100;
    for (let i = 0; i < n; i++) {
      let v = Math.min(255, Math.max(0, g[i])) / 255;
      v = Math.pow(v, gamma);
      g[i] = ((v - 0.5) * k + 0.5) * 255;
    }
    const step = 255 / (LEVELS - 1);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const old = Math.min(255, Math.max(0, g[i]));
        const q = Math.round(old / step) * step;
        const err = old - q;
        g[i] = q;
        if (x + 1 < W) g[i + 1] += (err * 7) / 16;
        if (y + 1 < H) {
          if (x > 0) g[i + W - 1] += (err * 3) / 16;
          g[i + W] += (err * 5) / 16;
          if (x + 1 < W) g[i + W + 1] += err / 16;
        }
      }
    }
    for (let i = 0; i < n; i++) { const v = Math.round(g[i]); px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v; px[i * 4 + 3] = 255; }
  }

  async function send() {
    const key = keyInput.value.trim();
    if (!key) { msg.textContent = 'Enter the upload key.'; return; }
    if (remember.checked) localStorage.setItem('kindleUploadKey', key);
    else localStorage.removeItem('kindleUploadKey');
    const btn = $('sendBtn');
    btn.disabled = true;
    msg.textContent = 'Sending...';
    try {
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      const res = await fetch('/api/kindle', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Upload-Key': key }, body: blob });
      msg.textContent = res.ok ? 'Sent. The Kindle will show it within about a minute.' : res.status === 401 ? 'Wrong upload key.' : 'Upload failed: ' + (await res.text());
    } catch (e) {
      msg.textContent = 'Upload failed: ' + e.message;
    } finally {
      btn.disabled = false;
    }
  }
})();
