/* =====================================================================
   ÇINAR ARENA · ortak katman
   - Presence: ana menüde "kaç kişi içeride" sayacı (lobi sunucusu otomatik seçilir)
   - createRoom: kelime/hafıza oyunları için sunucusuz oda (ilk açan sunucu olur)
   - makeChat: ortak sohbet kutusu
   ===================================================================== */
(function () {
  'use strict';
  const qs = new URLSearchParams(location.search);
  const ROOM = (qs.get('oda') || 'cinar').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24) || 'cinar';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cleanName = n => String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || 'Oyuncu';
  const cleanMsg = t => String(t || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 120);
  const getName = () => { try { return localStorage.getItem('cinar-arena-name') || ''; } catch (e) { return ''; } };
  const setName = n => { try { localStorage.setItem('cinar-arena-name', n); } catch (e) { } };
  const NET_ERR = ['network', 'server-error', 'socket-error', 'socket-closed'];

  function peerOpts() {
    const o = { debug: 0 };
    if (qs.get('peerhost')) {
      o.host = qs.get('peerhost'); o.port = +qs.get('peerport') || 9000;
      o.path = qs.get('peerpath') || '/'; o.secure = qs.get('peersecure') === '1';
    }
    return o;
  }
  function loadScript(url) {
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = url;
      s.onload = () => res(); s.onerror = () => rej(new Error('load'));
      document.head.appendChild(s);
    });
  }
  let libP = null;
  function loadPeerLib() {
    if (window.Peer) return Promise.resolve();
    if (libP) return libP;
    libP = (async () => {
      const urls = [qs.get('peerlib'), 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
        'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'].filter(Boolean);
      for (const u of urls) { try { await loadScript(u); if (window.Peer) return; } catch (e) { } }
      throw new Error('peerjs');
    })();
    libP.catch(() => { libP = null; });
    return libP;
  }
  const link = path => path + location.search;

  /* ---------------- PRESENCE (kaç kişi içeride) ---------------- */
  const Presence = {
    start(game, onCounts) {
      const LOBBY = 'ozelcinar-lobi-v1-' + ROOM;
      let sid = 0, retries = 0, peer = null, timers = [], pending = false;
      function clean() {
        sid++; pending = false;
        timers.forEach(t => { clearInterval(t); clearTimeout(t); }); timers = [];
        try { peer && peer.destroy(); } catch (e) { } peer = null;
      }
      async function go() {
        clean(); const my = sid;
        try { await loadPeerLib(); } catch (e) { return; }
        if (my !== sid) return;
        tryHost(my);
      }
      function retry() {
        if (pending) return; pending = true; const my = sid; retries++;
        setTimeout(() => { if (my === sid) go(); }, 700 + Math.random() * 1500 + Math.min(retries, 10) * 400);
      }
      function tryHost(my) {
        let p; try { p = new Peer(LOBBY, peerOpts()); } catch (e) { retry(); return; }
        peer = p;
        p.on('open', () => { if (my === sid) { retries = 0; asHost(my, p); } });
        p.on('disconnected', () => { if (my === sid) { try { p.reconnect(); } catch (e) { } } });
        p.on('error', err => {
          if (my !== sid) return;
          if (err.type === 'unavailable-id') { try { p.destroy(); } catch (e) { } peer = null; asClient(my); }
          else if (NET_ERR.includes(err.type)) retry();
        });
      }
      function asHost(my, p) {
        const conns = new Map();
        const compute = () => {
          const c = { hub: 0, patlat: 0, sudoku: 0, cark: 0, kelime: 0, hafiza: 0, ingilizce: 0 };
          if (game in c) c[game]++;
          for (const g of conns.values()) if (g in c) c[g]++;
          return c;
        };
        const bc = () => {
          const c = compute(); onCounts && onCounts(c);
          for (const cn of conns.keys()) if (cn.open) { try { cn.send({ t: 'cnt', c }); } catch (e) { } }
        };
        p.on('connection', cn => {
          conns.set(cn, null);
          cn.on('data', m => { if (m && m.t === 'g') { conns.set(cn, String(m.g)); bc(); } });
          const gone = () => { if (conns.delete(cn)) bc(); };
          cn.on('close', gone); cn.on('error', gone);
        });
        timers.push(setInterval(bc, 4000)); bc();
      }
      function asClient(my) {
        let p; try { p = new Peer(peerOpts()); } catch (e) { retry(); return; }
        peer = p; let last = Date.now();
        p.on('open', () => {
          if (my !== sid) return;
          const c = p.connect(LOBBY, { reliable: true });
          timers.push(setTimeout(() => { if (my === sid && !c.open) retry(); }, 9000));
          c.on('open', () => { retries = 0; last = Date.now(); c.send({ t: 'g', g: game }); });
          c.on('data', m => { if (m && m.t === 'cnt') { last = Date.now(); onCounts && onCounts(m.c); } });
          c.on('close', () => { if (my === sid) retry(); });
          c.on('error', () => { if (my === sid) retry(); });
          timers.push(setInterval(() => { if (my === sid && c.open && Date.now() - last > 12000) retry(); }, 3000));
        });
        p.on('error', err => {
          if (my !== sid) return;
          if (err.type === 'peer-unavailable' || NET_ERR.includes(err.type)) retry();
        });
      }
      addEventListener('pagehide', () => { try { peer && peer.destroy(); } catch (e) { } });
      go();
    }
  };

  /* ---------------- ODA (sunucusuz çok oyunculu) ---------------- */
  function createRoom(cfg) {
    const R = { role: null, pid: null, peer: null, conn: null, sid: 0, retries: 0, logic: null, players: new Map(), seq: 0, worker: null, timer: null, tick: 0, lastS: 0, wd: null, pending: false };
    const HOST_ID = 'ozelcinar-' + cfg.game + '-v1-' + ROOM;
    const status = t => cfg.onStatus && cfg.onStatus(t);
    const api = {
      broadcast: () => pushAll(),
      sendTo: (pid, m) => {
        const p = R.players.get(pid); if (!p) return;
        if (p.conn) { if (p.conn.open) { try { p.conn.send({ t: 'r', m }); } catch (e) { } } } else cfg.onMsg && cfg.onMsg(m);
      }
    };
    function stopTicker() {
      if (R.worker) { try { R.worker.terminate(); } catch (e) { } R.worker = null; }
      if (R.timer) { clearInterval(R.timer); R.timer = null; }
    }
    function startTicker(fn) {
      stopTicker();
      try {
        const url = URL.createObjectURL(new Blob(['setInterval(function(){postMessage(1)},250)'], { type: 'text/javascript' }));
        R.worker = new Worker(url); R.worker.onmessage = () => fn();
      } catch (e) { R.timer = setInterval(fn, 250); }
    }
    function teardown() {
      R.sid++; stopTicker();
      if (R.wd) { clearInterval(R.wd); R.wd = null; }
      for (const p of R.players.values()) if (p.conn) { try { p.conn.close(); } catch (e) { } }
      R.players.clear();
      if (R.conn) { try { R.conn.close(); } catch (e) { } R.conn = null; }
      if (R.peer) { try { R.peer.destroy(); } catch (e) { } R.peer = null; }
      R.role = null; R.logic = null; R.pid = null; R.pending = false;
    }
    function retry(msg) {
      if (R.pending) return; R.pending = true; const my = R.sid; R.retries++;
      status(msg || 'Yeniden bağlanılıyor…'); cfg.onRole && cfg.onRole(null);
      setTimeout(() => { if (my === R.sid) start(); }, 600 + Math.random() * 1400 + Math.min(R.retries, 8) * 300);
    }
    async function start() {
      teardown(); const my = R.sid; status('Bağlanılıyor…');
      try { await loadPeerLib(); } catch (e) {
        if (my !== R.sid) return;
        status('Çok oyunculu bağlantı kurulamadı (ağ engeli olabilir). Tek başına oynayabilirsin.');
        cfg.onOffline && cfg.onOffline(); return;
      }
      if (my !== R.sid) return;
      tryHost(my);
    }
    function solo() { teardown(); becomeHost(); }
    function tryHost(my) {
      let p; try { p = new Peer(HOST_ID, peerOpts()); } catch (e) { retry(); return; }
      R.peer = p;
      p.on('open', () => { if (my === R.sid) becomeHost(); });
      p.on('connection', c => hostAccept(c, my));
      p.on('disconnected', () => { if (my === R.sid) { try { p.reconnect(); } catch (e) { } } });
      p.on('error', err => {
        if (my !== R.sid) return;
        if (err.type === 'unavailable-id') { try { p.destroy(); } catch (e) { } R.peer = null; connectClient(my); }
        else if (!R.role && NET_ERR.includes(err.type)) retry('Eşleşme sunucusuna ulaşılamıyor…');
      });
    }
    function becomeHost() {
      R.role = 'host'; R.retries = 0; R.players = new Map(); R.seq = 0; R.tick = 0;
      R.logic = cfg.logic(api); R.pid = 'L';
      const name = cleanName(cfg.getName());
      R.players.set('L', { name, conn: null });
      R.logic.onJoin('L', name);
      startTicker(() => {
        if (!R.logic) return;
        R.logic.tick(Date.now()); R.tick++;
        if (R.tick % 2 === 0) pushAll();
      });
      status('🖥️ Sunucu sensin (sekmeyi açık tut)'); cfg.onRole && cfg.onRole('host');
      pushAll();
    }
    function pushAll() {
      if (!R.logic) return;
      for (const [pid, p] of R.players) {
        let s; try { s = R.logic.snapshot(pid); } catch (e) { console.error(e); continue; }
        if (p.conn) { if (p.conn.open) { try { p.conn.send({ t: 's', s }); } catch (e) { } } }
        else cfg.onState && cfg.onState(s, true);
      }
    }
    function chatAll(n, m) {
      cfg.onChat && cfg.onChat(n, m);
      for (const p of R.players.values()) if (p.conn && p.conn.open) { try { p.conn.send({ t: 'c', n, m }); } catch (e) { } }
    }
    function hostAccept(conn, my) {
      if (my !== R.sid) return;
      if (R.players.size >= 40) { conn.on('open', () => conn.close()); return; }
      const pl = { pid: null, lastChat: 0 };
      conn.on('data', m => {
        if (!m || !R.logic || my !== R.sid) return;
        if (m.t === 'j') {
          if (pl.pid) return;
          pl.pid = 'p' + (++R.seq); const name = cleanName(m.n);
          R.players.set(pl.pid, { name, conn });
          R.logic.onJoin(pl.pid, name);
          try { conn.send({ t: 'h', you: pl.pid }); } catch (e) { }
          chatAll('', name + ' katıldı 👋'); pushAll();
        } else if (m.t === 'a' && pl.pid) {
          R.logic.onAction(pl.pid, m.m); pushAll();
        } else if (m.t === 'c' && pl.pid) {
          const now = Date.now(), txt = cleanMsg(m.m);
          if (!txt || now - pl.lastChat < 800) return;
          pl.lastChat = now; chatAll(R.players.get(pl.pid).name, txt);
        }
      });
      const gone = () => {
        if (!pl.pid || !R.players.has(pl.pid)) return;
        const nm = R.players.get(pl.pid).name; R.players.delete(pl.pid);
        R.logic && R.logic.onLeave(pl.pid); pl.pid = null;
        chatAll('', nm + ' ayrıldı'); pushAll();
      };
      conn.on('close', gone); conn.on('error', gone);
    }
    function connectClient(my) {
      let p; try { p = new Peer(peerOpts()); } catch (e) { retry(); return; }
      R.peer = p;
      p.on('open', () => {
        if (my !== R.sid) return;
        const conn = p.connect(HOST_ID, { reliable: true }); R.conn = conn;
        status('Odaya bağlanılıyor…');
        const to = setTimeout(() => { if (my === R.sid && !conn.open) retry('Odaya ulaşılamadı, tekrar deneniyor…'); }, 9000);
        conn.on('open', () => {
          clearTimeout(to); if (my !== R.sid) return;
          R.role = 'client'; R.retries = 0; R.lastS = Date.now();
          conn.send({ t: 'j', n: cleanName(cfg.getName()) });
          R.wd = setInterval(() => { if (my === R.sid && Date.now() - R.lastS > 6000) hostLost(); }, 1500);
        });
        conn.on('data', m => {
          if (!m || my !== R.sid) return;
          if (m.t === 's') { R.lastS = Date.now(); cfg.onState && cfg.onState(m.s, false); }
          else if (m.t === 'h') { R.pid = m.you; status('🟢 Bağlı'); cfg.onRole && cfg.onRole('client'); }
          else if (m.t === 'c') cfg.onChat && cfg.onChat(m.n, m.m);
          else if (m.t === 'r') cfg.onMsg && cfg.onMsg(m.m);
        });
        conn.on('close', () => { clearTimeout(to); if (my === R.sid) hostLost(); });
        conn.on('error', () => { clearTimeout(to); if (my === R.sid) hostLost(); });
      });
      p.on('error', err => {
        if (my !== R.sid) return;
        if (err.type === 'peer-unavailable') retry('Sunucu bulunamadı, tekrar deneniyor…');
        else if (NET_ERR.includes(err.type)) retry('Eşleşme sunucusuna ulaşılamıyor…');
      });
    }
    function hostLost() { teardown(); retry('Sunucu bağlantısı koptu, yeniden bağlanılıyor…'); }
    addEventListener('pagehide', () => {
      for (const p of R.players.values()) if (p.conn) { try { p.conn.close(); } catch (e) { } }
      try { R.peer && R.peer.destroy(); } catch (e) { }
    });
    return {
      start, solo, stop: teardown,
      get role() { return R.role; }, get pid() { return R.pid; },
      act(m) {
        if (R.role === 'host' && R.logic) { R.logic.onAction('L', m); pushAll(); }
        else if (R.role === 'client' && R.conn && R.conn.open) R.conn.send({ t: 'a', m });
      },
      chat(text) {
        const m = cleanMsg(text); if (!m) return;
        if (R.role === 'host') chatAll(cleanName(cfg.getName()), m);
        else if (R.role === 'client' && R.conn && R.conn.open) R.conn.send({ t: 'c', m });
      }
    };
  }

  /* ---------------- SOHBET KUTUSU ---------------- */
  function makeChat(el, send) {
    el.classList.add('cn-chat');
    el.innerHTML = '<h3>💬 Sohbet</h3><div class="cn-chatlog"></div><input class="cn-chatin" maxlength="120" placeholder="Mesaj yaz… (Enter ile gönder)" autocomplete="off">';
    const log = el.querySelector('.cn-chatlog'), inp = el.querySelector('input');
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { const v = inp.value; inp.value = ''; if (cleanMsg(v)) send(v); }
    });
    return {
      add(n, m) {
        const d = document.createElement('div');
        if (n) d.innerHTML = '<b>' + esc(n) + ':</b> ' + esc(m); else { d.className = 'sys'; d.textContent = m; }
        log.appendChild(d);
        while (log.children.length > 60) log.removeChild(log.firstChild);
        log.scrollTop = log.scrollHeight;
      },
      clear() { log.innerHTML = ''; }
    };
  }


  /* ---------------- SES EFEKTLERİ (WebAudio, dosya gerektirmez) ---------------- */
  const Sound = (() => {
    let ctx = null, master = null, muted = false, btn = null;
    try { muted = localStorage.getItem('cinar-mute') === '1'; } catch (e) { }
    function unlock() {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') ctx.resume();
    }
    ['pointerdown', 'keydown', 'touchstart', 'mousedown'].forEach(e => addEventListener(e, unlock, { passive: true }));
    function tone(f, d, o) {
      o = o || {};
      if (!ctx || muted) return;
      const t = ctx.currentTime + (o.delay || 0), osc = ctx.createOscillator(), g = ctx.createGain(), vol = o.vol || 0.2;
      osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(f, t);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.to), t + d);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + (o.attack || 0.006));
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      osc.connect(g); g.connect(master); osc.start(t); osc.stop(t + d + 0.05);
    }
    function noise(d, o) {
      o = o || {};
      if (!ctx || muted) return;
      const t = ctx.currentTime + (o.delay || 0), n = Math.floor(ctx.sampleRate * d), buf = ctx.createBuffer(1, n, ctx.sampleRate), data = buf.getChannelData(0);
      for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = ctx.createBufferSource(); src.buffer = buf;
      const f = ctx.createBiquadFilter(); f.type = o.type || 'highpass'; f.frequency.value = o.freq || 3000;
      const g = ctx.createGain(); g.gain.setValueAtTime(o.vol || 0.2, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      src.connect(f); f.connect(g); g.connect(master); src.start(t);
    }
    const bell = (f, delay, vol) => { tone(f, 0.7, { vol: vol || 0.18, delay }); tone(f * 2.01, 0.45, { vol: (vol || 0.18) * 0.35, delay }); tone(f * 3.99, 0.2, { vol: (vol || 0.18) * 0.12, delay }); };
    const lastAt = {};
    const FX = {
      click() { tone(760, 0.05, { type: 'triangle', vol: 0.1, to: 520 }); },
      flip() { tone(380, 0.09, { type: 'triangle', vol: 0.16, to: 640 }); noise(0.04, { vol: 0.05, freq: 5000 }); },
      chime() { bell(1318.5, 0, 0.17); bell(1568, 0.07, 0.16); bell(2093, 0.14, 0.15); noise(0.25, { vol: 0.05, freq: 7000, delay: 0.05 }); },
      pop() { noise(0.14, { vol: 0.22, freq: 2500 }); tone(320, 0.14, { type: 'sine', vol: 0.18, to: 90 }); },
      wrong() { tone(240, 0.22, { type: 'sawtooth', vol: 0.1, to: 140 }); tone(180, 0.22, { type: 'square', vol: 0.05, to: 110, delay: 0.05 }); },
      correct() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.28, { type: 'triangle', vol: 0.17, delay: i * 0.07 })); bell(1568, 0.28, 0.1); },
      start() { tone(660, 0.1, { type: 'triangle', vol: 0.14 }); tone(990, 0.16, { type: 'triangle', vol: 0.14, delay: 0.1 }); },
      end() { tone(659, 0.18, { type: 'sine', vol: 0.15 }); tone(494, 0.18, { type: 'sine', vol: 0.15, delay: 0.14 }); tone(392, 0.32, { type: 'sine', vol: 0.15, delay: 0.28 }); },
      tick() { tone(1000, 0.04, { type: 'square', vol: 0.05 }); },
      win() { [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => { bell(f, i * 0.09, 0.14); }); },
      chat() { tone(880, 0.06, { type: 'sine', vol: 0.1 }); tone(1175, 0.09, { type: 'sine', vol: 0.09, delay: 0.06 }); },
      join() { tone(520, 0.08, { type: 'triangle', vol: 0.1 }); tone(780, 0.1, { type: 'triangle', vol: 0.1, delay: 0.07 }); },
      eat() { tone(520 + Math.random() * 220, 0.07, { type: 'sine', vol: 0.09, to: 980 }); },
      kill() { [392, 523.25, 659.25].forEach((f, i) => tone(f, 0.16, { type: 'square', vol: 0.08, delay: i * 0.06 })); noise(0.18, { vol: 0.1, freq: 1800 }); },
      swap() { tone(480, 0.07, { type: 'triangle', vol: 0.1, to: 720 }); },
      gem(n) { const sc = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5], f = sc[Math.max(0, Math.min(sc.length - 1, (n | 0) - 1))]; tone(f, 0.22, { type: 'triangle', vol: 0.16 }); tone(f * 2, 0.14, { type: 'sine', vol: 0.06 }); noise(0.07, { vol: 0.06, freq: 4500 }); },
      stripe() { tone(260, 0.32, { type: 'sawtooth', vol: 0.08, to: 1500 }); noise(0.3, { vol: 0.12, freq: 2500 }); tone(880, 0.2, { type: 'triangle', vol: 0.1, delay: 0.12 }); },
      boom() { noise(0.42, { vol: 0.28, freq: 700, type: 'lowpass' }); tone(150, 0.4, { type: 'sine', vol: 0.28, to: 38 }); tone(660, 0.12, { type: 'square', vol: 0.05, to: 200 }); },
      rainbow() { [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.12, delay: i * 0.05 })); noise(0.5, { vol: 0.08, freq: 6000, delay: 0.1 }); },
      big(n) { const k = Math.max(4, Math.min(8, n | 0)) - 4, base = [392, 440, 523.25, 659.25, 784][k]; [1, 1.26, 1.5, 2].slice(0, 2 + Math.min(2, k)).forEach((m, i) => tone(base * m, 0.3, { type: 'triangle', vol: 0.15, delay: i * 0.06 })); tone(base / 2, 0.45, { type: 'sine', vol: 0.2, to: base / 4 }); noise(0.2 + k * 0.05, { vol: 0.1 + k * 0.02, freq: 3000 }); },
      shuffle() { tone(300, 0.45, { type: 'triangle', vol: 0.08, to: 900 }); tone(900, 0.3, { type: 'triangle', vol: 0.06, to: 400, delay: 0.2 }); },
      die() { tone(420, 0.55, { type: 'sawtooth', vol: 0.14, to: 55 }); noise(0.35, { vol: 0.14, freq: 900, type: 'lowpass' }); }
    };
    function play(name, arg) {
      if (!ctx || muted || !FX[name]) return;
      const now = performance.now(); if (name === 'eat' && now - (lastAt.eat || 0) < 70) return; lastAt[name] = now;
      try { FX[name](arg); } catch (e) { }
    }
    function setMuted(m) {
      muted = !!m; try { localStorage.setItem('cinar-mute', muted ? '1' : '0'); } catch (e) { }
      if (btn) { btn.textContent = muted ? '🔇' : '🔊'; btn.title = muted ? 'Sesi aç' : 'Sesi kapat'; }
    }
    function mountToggle(pos) {
      btn = document.createElement('button');
      btn.style.cssText = 'position:fixed;z-index:60;width:42px;height:42px;border-radius:50%;border:1px solid rgba(246,215,122,.55);background:rgba(8,12,24,.8);color:#fff;font-size:20px;cursor:pointer;padding:0;margin:0;display:flex;align-items:center;justify-content:center;' +
        Object.entries(pos || { right: '14px', bottom: '14px' }).map(([k, v]) => k + ':' + v).join(';');
      btn.addEventListener('click', () => { unlock(); setMuted(!muted); if (!muted) play('click'); });
      document.body.appendChild(btn); setMuted(muted);
    }
    return { play, mountToggle, get muted() { return muted; }, get state() { return ctx ? ctx.state : 'none'; } };
  })();

  /* ---------------- ORTAK TEMA ---------------- */
  const CSS = `
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
[hidden]{display:none!important}
html,body{margin:0;min-height:100%;background:radial-gradient(ellipse at top,#10182e,#04060b 70%) fixed;color:#e8eefc;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.cn-wrap{max-width:1100px;margin:0 auto;padding:14px}
.cn-top{display:flex;align-items:center;gap:12px;margin-bottom:12px;flex-wrap:wrap}
.cn-top img{height:46px;width:auto;filter:drop-shadow(0 0 10px rgba(230,170,50,.35))}
.cn-top h1{font-size:22px;margin:0;background:linear-gradient(90deg,#f6d77a,#d9a032,#f6d77a);-webkit-background-clip:text;background-clip:text;color:transparent}
.cn-back{color:#9db4e6;text-decoration:none;font-size:14px;border:1px solid #2b3a63;border-radius:10px;padding:7px 12px}
.cn-back:hover{border-color:#f6d77a;color:#f6d77a}
.cn-badge{margin-left:auto;font-size:12px;color:#8ea0c4}
.cn-panel{background:rgba(14,20,36,.92);border:1px solid rgba(120,160,255,.22);border-radius:16px;padding:16px}
.cn-panel h3{margin:0 0 10px;font-size:13px;letter-spacing:.1em;color:#f6d77a}
.cn-btn{padding:12px 18px;border:0;border-radius:12px;font-size:16px;font-weight:700;cursor:pointer;color:#1b1204;background:linear-gradient(90deg,#f6d77a,#d9a032)}
.cn-btn:hover{filter:brightness(1.08)}.cn-btn:disabled{opacity:.5;cursor:default}
.cn-btn.ghost{background:transparent;color:#9db4e6;border:1px solid #2b3a63;font-size:14px;font-weight:600}
.cn-input{width:100%;padding:12px 14px;border-radius:12px;border:1px solid #2b3a63;background:#0a1020;color:#fff;font-size:17px;outline:none}
.cn-input:focus{border-color:#f6d77a;box-shadow:0 0 0 3px rgba(246,215,122,.15)}
.cn-grid{display:grid;grid-template-columns:1fr 320px;gap:12px;align-items:start}
.cn-side{display:flex;flex-direction:column;gap:12px}
@media(max-width:820px){.cn-grid{grid-template-columns:1fr}}
.cn-overlay{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(4,6,11,.88);z-index:20;padding:16px}
.cn-overlay[hidden]{display:none}
.cn-card{width:min(420px,100%);background:rgba(14,20,36,.96);border:1px solid rgba(120,160,255,.25);border-radius:18px;padding:26px 24px 20px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.6)}
.cn-card img{height:84px;filter:drop-shadow(0 0 14px rgba(230,170,50,.35))}
.cn-card h1{margin:4px 0;font-size:30px;background:linear-gradient(90deg,#f6d77a,#d9a032,#f6d77a);-webkit-background-clip:text;background-clip:text;color:transparent}
.cn-card p{color:#8ea0c4;font-size:13px;margin:0 0 16px}
.cn-card .cn-btn{width:100%;margin-top:10px}
.cn-status{min-height:20px;margin-top:12px;font-size:13px;color:#f6d77a}
.cn-chat .cn-chatlog{height:170px;overflow:auto;margin-bottom:8px;font-size:13px}
.cn-chat .cn-chatlog div{margin:3px 0;padding:4px 9px;border-radius:9px;background:rgba(8,12,24,.6);color:#d6e0f7;word-break:break-word}
.cn-chat .cn-chatlog b{color:#f6d77a}.cn-chat .cn-chatlog .sys{color:#8ea0c4;font-style:italic}
.cn-chat input{width:100%;padding:9px 12px;border-radius:10px;border:1px solid #2b3a63;background:#0a1020;color:#fff;font-size:14px;outline:none}
.cn-board{margin:0;padding:0;list-style:none;font-size:14px}
.cn-board li{display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid #1d2a4a}
.cn-board li.me{color:#f6d77a}.cn-board .n{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cn-board b{color:#fff}
`;
  function injectCss() { const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); }

  /* ---------------- SKOR TABLOSU ---------------- */
  // Ortak (herkesin gördüğü) tablo için Firebase Realtime Database adresini buraya yaz.
  // Örnek: 'https://cinar-arena-default-rtdb.europe-west1.firebasedatabase.app'
  // Boş bırakılırsa tablo sadece bu cihazdaki rekorları gösterir.
  const SCORE_DB = 'https://cinar-arena-default-rtdb.firebaseio.com';
  const SC_CSS = `.cn-sc{text-align:left}
.cn-sc button,.cn-sc-bar button,.cn-sc-x{width:auto;margin:0;font-weight:600;filter:none;box-shadow:none;line-height:1.2}
.cn-sc-bar{text-align:left}
.cn-sc-h{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px}
.cn-sc-h b{color:#f6d77a;font-size:15px;letter-spacing:.06em}
.cn-sc-tabs{display:flex;gap:4px}
.cn-sc-tabs button,.cn-sc-chips button{border:1px solid #2b3a63;background:#0f1830;color:#9db4e6;border-radius:10px;padding:5px 10px;font-size:12px;cursor:pointer;font-family:inherit}
.cn-sc-tabs button.on,.cn-sc-chips button.on{border-color:#f6d77a;color:#f6d77a;background:rgba(246,215,122,.1)}
.cn-sc-chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
.cn-sc-l{list-style:none;margin:0;padding:0;font-size:14px}
.cn-sc-l li{display:flex;align-items:center;gap:8px;padding:6px 4px;border-bottom:1px solid #1d2a4a;color:#d6e0f7}
.cn-sc-l li.me{color:#f6d77a;background:rgba(246,215,122,.07);border-radius:8px}
.cn-sc-l .n{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cn-sc-l b{color:#fff}
.cn-sc-r{width:28px;text-align:center}
.cn-sc-e{color:#8ea0c4;justify-content:center;padding:14px 4px!important}
.cn-sc-f{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;font-size:12px;color:#8ea0c4}
.cn-sc-more{border:0;background:none;color:#9db4e6;font-size:13px;cursor:pointer;padding:4px 0;font-family:inherit}
.cn-sc-more:hover{color:#f6d77a}
.cn-sc-s{margin-top:8px;font-size:11px;color:#6d7fa5;line-height:1.5;text-align:center}
.cn-sc-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 12px;padding:8px 12px;border-radius:12px;border:1px solid rgba(246,215,122,.35);background:rgba(246,215,122,.07);font-size:13px;color:#d6e0f7;text-align:left}
.cn-sc-bar b{color:#f6d77a}
.cn-sc-bar button{border:1px solid #2b3a63;background:#0f1830;color:#f6d77a;border-radius:9px;padding:5px 12px;font-size:12px;cursor:pointer;font-family:inherit;flex:0 0 auto}
.cn-sc-modal{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(4,6,11,.88);z-index:120;padding:16px;overflow:auto}
.cn-sc-card{position:relative;width:min(420px,100%);max-height:100%;overflow:auto;background:rgba(14,20,36,.97);border:1px solid rgba(120,160,255,.25);border-radius:18px;padding:18px 18px 14px;text-align:left;box-shadow:0 20px 60px rgba(0,0,0,.6);color:#e8eefc;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
.cn-sc-more[hidden]{display:none}
.cn-sc-card .cn-sc-h{padding-right:30px}
.cn-sc-x{position:absolute;top:8px;right:10px;border:0;background:none;color:#8ea0c4;font-size:20px;cursor:pointer;padding:4px 8px}
.cn-toast{position:fixed;left:50%;bottom:78px;transform:translate(-50%,20px);opacity:0;pointer-events:none;z-index:130;background:rgba(14,20,36,.97);border:1px solid #f6d77a;color:#f6d77a;font-weight:700;font-size:15px;padding:10px 18px;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.6);transition:all .3s;max-width:92vw;text-align:center}
.cn-toast.on{opacity:1;transform:translate(-50%,0)}
`;
  let scCssIn = false;
  const scCss = () => { if (scCssIn) return; scCssIn = true; const s = document.createElement('style'); s.id = 'cn-sc-css'; s.textContent = SC_CSS; document.head.appendChild(s); };
  const Scores = (() => {
    const DB = (qs.get('skordb') || SCORE_DB).replace(/\/+$/, '');
    const GAMES = {
      patlat: { t: 'Renk Patlat', e: '💎', note: 'Ölçüt: tek turda yapılan en yüksek puan' },
      sudoku: { t: 'Sudoku', e: '🔢', note: 'Ölçüt: tek bulmacada alınan en yüksek puan (zorluk + hız - hata)' },
      cark: { t: 'Kelime Çarkı', e: '🎡', note: 'Ölçüt: bir oturumdaki toplam puan' },
      kelime: { t: 'Kelime', e: '🔤', note: 'Ölçüt: bir oturumdaki toplam puan' },
      hafiza: { t: 'Hafıza', e: '🧠', note: 'Ölçüt: bir oturumdaki toplam puan' },
      ingilizce: { t: 'İngilizce', e: '🇬🇧', note: 'Ölçüt: toplam XP (haftalıkta o haftaki XP)' }
    };
    const LS = 'cinar-skor-v1';
    const dayNum = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 864e5);
    const weekOfDay = d => 'w' + Math.floor((d + 3) / 7);   // hafta pazartesi başlar
    const weekId = () => weekOfDay(dayNum());
    const fold = s => String(s).replace(/İ/g, 'i').replace(/ı/g, 'i').toLowerCase().replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u');
    const keyOf = n => fold(n).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'oyuncu';
    const fmt = n => Number(n).toLocaleString('tr-TR');
    const valid = r => r && typeof r.s === 'number' && typeof r.n === 'string';
    const byScore = (a, b) => b.s - a.s || (a.t || 0) - (b.t || 0);

    let store = {};
    try { store = JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { store = {}; }
    const persist = () => { try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) { } };
    const slot = (g, p) => ((store[g] = store[g] || {})[p] = store[g][p] || {});
    (() => { const wk = weekId(); for (const g in store) for (const p in store[g]) if (p !== 'all' && p !== wk) delete store[g][p]; })();

    const net = (url, opt) => {
      const c = new AbortController(), to = setTimeout(() => c.abort(), 7000);
      return fetch(url, Object.assign({ signal: c.signal }, opt)).finally(() => clearTimeout(to));
    };
    const cache = new Map();

    async function send(game, pk, key, rec) {
      if (!DB) return 'fail';
      try {
        const r = await net(DB + '/skor/' + game + '/' + pk + '/' + key + '.json', { method: 'PUT', body: JSON.stringify({ n: rec.n, s: rec.s, t: rec.t }), keepalive: true });
        // 401/403: sunucuda zaten daha yüksek bir skor var (kural reddetti); tekrar denemeye gerek yok
        if (r.ok) { rec.ok = 1; cache.clear(); persist(); return 'ok'; }
        if (r.status === 401 || r.status === 403) {
          // kural reddetti: sunucuda gerçekten bizimkinden yüksek/eşit bir skor var mı diye doğrula
          try {
            const g = await net(DB + '/skor/' + game + '/' + pk + '/' + key + '.json');
            const cur = g.ok ? await g.json() : null;
            if (cur && typeof cur.s === 'number' && cur.s >= rec.s) { rec.ok = 1; cache.clear(); persist(); return 'rejected'; }
          } catch (e) { }
          console.warn('Skor yazılamadı (401): Firebase Rules ayarını kontrol et.');
        }
      } catch (e) { }
      return 'fail';
    }
    let flushing = false;
    async function flush() {
      if (!DB || flushing) return; flushing = true;
      try {
        for (const g in store) for (const p in store[g]) for (const k in store[g][p]) { const r = store[g][p][k]; if (r && r.ok === 0) await send(g, p, k, r); }
      } finally { flushing = false; }
    }

    async function top(game, pk, n, fresh) {
      pk = pk === 'w' ? weekId() : pk; n = n || 10;
      const ck = game + '/' + pk + '/' + n, c = cache.get(ck);
      if (!fresh && c && Date.now() - c.at < 15000) return c.v;
      let v = null;
      if (DB) {
        try {
          const r = await net(DB + '/skor/' + game + '/' + pk + '.json?orderBy=%22s%22&limitToLast=' + n);
          if (r.ok) { const o = (await r.json()) || {}; v = { online: true, rows: Object.values(o).filter(valid).sort(byScore).slice(0, n) }; }
        } catch (e) { }
      }
      if (!v) v = { online: false, rows: Object.values(slot(game, pk)).filter(valid).sort(byScore).slice(0, n).map(r => ({ n: r.n, s: r.s, t: r.t })) };
      cache.set(ck, { at: Date.now(), v }); return v;
    }

    function myBest(game, pk, name) {
      pk = pk === 'w' ? weekId() : pk;
      const r = slot(game, pk)[keyOf(name || getName())]; return r ? r.s : 0;
    }

    // vals: sayı (hem haftalık hem tüm zamanlar) ya da { all, w }
    async function submit(game, name, vals) {
      if (!GAMES[game]) return null;
      name = cleanName(name); const key = keyOf(name);
      const v = typeof vals === 'number' ? { all: vals, w: vals } : (vals || {});
      const wk = weekId(), res = { pbAll: false, pbWeek: false, rank: 0, online: false }, jobs = [];
      for (const [pk, raw, flag] of [['all', v.all, 'pbAll'], [wk, v.w, 'pbWeek']]) {
        const val = Math.min(1000000, Math.floor(+raw || 0)); if (!(val > 0)) continue;
        const sl = slot(game, pk), old = sl[key];
        if (old && old.s >= val) continue;
        const rec = { n: name, s: val, t: Date.now(), ok: 0 }; sl[key] = rec; res[flag] = true; jobs.push(send(game, pk, key, rec).then(st => { if (st === 'rejected') res[flag] = false; if (st === 'fail' && DB) res.failed = true; }));
      }
      persist(); await Promise.all(jobs);
      if (res.pbAll || res.pbWeek) {
        try {
          const t = await top(game, res.pbAll ? 'all' : wk, 10, true);
          res.online = t.online; res.rank = t.rows.findIndex(r => keyOf(r.n) === key) + 1;
        } catch (e) { }
      }
      return res;
    }

    /* ---- arayüz ---- */
    let toastEl = null, toastT = 0;
    function toast(msg) {
      scCss(); if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'cn-toast'; document.body.appendChild(toastEl); }
      toastEl.textContent = msg; toastEl.classList.add('on'); clearTimeout(toastT);
      toastT = setTimeout(() => toastEl.classList.remove('on'), 4200);
    }
    // oyunlar skor gönderdikten sonra çağırır: kısa bir bildirim + ses
    // opt.once: aynı oturumda (sayfa açıkken) tekrar tekrar bildirim çıkmasın diye anahtar
    const told = {};
    function announce(res, opt) {
      if (!res) return;
      if (res.failed) { if (!told.fail) { told.fail = 1; toast('⚠️ Skor ortak tabloya yazılamadı, bu cihazda saklandı. Firebase kurallarını kontrol et.'); } return; }
      const t = (opt && opt.once) ? (told[opt.once] = told[opt.once] || {}) : {};
      if (res.rank === 1 && res.pbAll) { if (t.first) return; t.first = 1; toast('🥇 Yeni genel rekor!'); Sound.play('win'); }
      else if (res.pbAll) { if (t.pb) return; t.pb = 1; toast('🏆 Kişisel rekorun!' + (res.rank ? ' Genel sıran: ' + res.rank : '')); Sound.play('chime'); }
      else if (res.pbWeek) { if (t.wk) return; t.wk = 1; toast('📅 Bu haftaki en iyin!' + (res.rank ? ' Haftalık sıran: ' + res.rank : '')); }
    }
    const medal = i => ['🥇', '🥈', '🥉'][i] || (i + 1) + '.';

    function mount(el, opt) {
      scCss(); opt = opt || {};
      const games = opt.games || null;
      let game = opt.game || (games && games[0]) || 'patlat', per = opt.period || 'w', more = false, tok = 0;
      el.classList.add('cn-sc');
      el.innerHTML =
        '<div class="cn-sc-h"><b>🏆 Rekorlar</b><span class="cn-sc-tabs"><button data-p="w" title="Pazartesi günü sıfırlanır">Bu hafta</button><button data-p="all">Tüm zamanlar</button></span></div>' +
        (games ? '<div class="cn-sc-chips">' + games.map(g => '<button data-g="' + g + '">' + GAMES[g].e + ' ' + GAMES[g].t + '</button>').join('') + '</div>' : '') +
        '<ol class="cn-sc-l"></ol><div class="cn-sc-f"><button class="cn-sc-more" hidden></button><span class="cn-sc-me"></span></div><div class="cn-sc-s"></div>';
      const $l = el.querySelector('.cn-sc-l'), $m = el.querySelector('.cn-sc-more'), $me = el.querySelector('.cn-sc-me'), $s = el.querySelector('.cn-sc-s');
      async function load() {
        const my = ++tok;
        el.querySelectorAll('[data-p]').forEach(b => b.classList.toggle('on', b.dataset.p === per));
        el.querySelectorAll('[data-g]').forEach(b => b.classList.toggle('on', b.dataset.g === game));
        $l.innerHTML = '<li class="cn-sc-e">Yükleniyor…</li>'; $m.hidden = true;
        const t = await top(game, per, 10); if (my !== tok) return;
        const meKey = keyOf(getName() || '');
        const show = more ? 10 : 5;
        $l.innerHTML = t.rows.length ? t.rows.slice(0, show).map((r, i) =>
          '<li class="' + (getName() && keyOf(r.n) === meKey ? 'me' : '') + '"><span class="cn-sc-r">' + medal(i) + '</span><span class="n">' + esc(r.n) + '</span><b>' + fmt(r.s) + '</b></li>').join('')
          : '<li class="cn-sc-e">Henüz rekor yok. İlk sen ol! 🥇</li>';
        if (t.rows.length > 5) { $m.hidden = false; $m.textContent = more ? '▲ İlk 5\'i göster' : '▼ İlk 10\'u göster'; } else $m.hidden = true;
        const b = getName() ? myBest(game, per) : 0;
        $me.textContent = b ? 'Senin en iyin: ' + fmt(b) : '';
        $s.innerHTML = GAMES[game].note + '<br>' + (t.online ? '🌐 Ortak tablo' : (DB ? '⚠️ Bağlanılamadı, bu cihazdaki rekorlar gösteriliyor' : '📱 Bu cihazdaki rekorlar'));
      }
      el.addEventListener('click', e => {
        const p = e.target.closest('[data-p]'), g = e.target.closest('[data-g]'), mo = e.target.closest('.cn-sc-more');
        if (p) { per = p.dataset.p; more = false; Sound.play('click'); load(); }
        else if (g) { game = g.dataset.g; more = false; Sound.play('click'); load(); }
        else if (mo) { more = !more; Sound.play('click'); load(); }
      });
      flush(); load();
      return { refresh: () => load(), setGame: g => { game = g; load(); } };
    }

    function openModal(game) {
      scCss(); const ov = document.createElement('div'); ov.className = 'cn-sc-modal';
      ov.innerHTML = '<div class="cn-sc-card"><button class="cn-sc-x" title="Kapat">✕</button><div class="cn-sc-box"></div></div>';
      const close = () => ov.remove();
      ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('.cn-sc-x')) close(); });
      document.body.appendChild(ov); Sound.play('click');
      mount(ov.querySelector('.cn-sc-box'), { game });
    }
    // oyun ekranlarında tek satırlık "rekor" çubuğu ve tabloyu açan düğme
    function mountBar(el, game) {
      scCss(); el.classList.add('cn-sc-bar');
      async function refresh() {
        const t = await top(game, 'all', 1);
        const r = t.rows[0];
        el.innerHTML = '<span>' + (r ? '🏆 Rekor: <b>' + esc(r.n) + '</b> · ' + fmt(r.s) : '🏆 Henüz rekor yok, ilk sen ol!') + '</span><button type="button">Tablo</button>';
        el.querySelector('button').onclick = () => openModal(game);
      }
      flush(); refresh(); return { refresh };
    }
    function mountButton(game, pos) {
      scCss(); const b = document.createElement('button');
      b.textContent = '🏆'; b.title = 'Rekor tablosu';
      b.style.cssText = 'position:fixed;z-index:80;width:42px;height:42px;border-radius:50%;border:1px solid rgba(246,215,122,.55);background:rgba(8,12,24,.8);color:#fff;font-size:20px;cursor:pointer;padding:0;margin:0;display:flex;align-items:center;justify-content:center;' +
        Object.entries(pos || { right: '14px', bottom: '64px' }).map(([k, v]) => k + ':' + v).join(';');
      b.addEventListener('click', () => openModal(game));
      document.body.appendChild(b); return b;
    }
    return { submit, top, myBest, mount, mountBar, mountButton, openModal, announce, toast, weekOfDay, dayNum, keyOf, get hasDb() { return !!DB; }, GAMES };
  })();

  window.Cinar = { Sound, ROOM, esc, cleanName, cleanMsg, getName, setName, peerOpts, loadPeerLib, link, Presence, createRoom, makeChat, injectCss, Scores, LOGO: 'data:image/png;base64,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' };
})();
