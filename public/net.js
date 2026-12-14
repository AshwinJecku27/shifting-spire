// Cloud networking over Supabase Realtime (secure websockets on port 443, so it works on strict networks).
// The world is saved in Supabase Postgres. The game simulation (server.js) runs automatically in one
// connected player's browser (the longest-connected visible player) and hands over seamlessly if they leave.
(function () {
  const SB_URL = 'https://ewptlttghdwpaghasqem.supabase.co';
  const SB_KEY = 'sb_publishable_uLeIdBEiJ9wH0KlzCoN4PQ_nlW4l76Y';
  const WORLD = 'main';
  const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
  function hash(pw, salt) {
    let h1 = 0x811c9dc5, h2 = 0x1234567; const s = salt + ':' + pw;
    for (let r = 0; r < 3000; r++) for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c ^ (h1 >>> 7), 2246822519); }
    return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
  }
  class Em { constructor() { this.h = {}; } on(e, f) { (this.h[e] = this.h[e] || []).push(f); return this; } _fire(e, ...a) { (this.h[e] || []).forEach((f) => f(...a)); } }
  class SSock extends Em {
    constructor(id) { super(); this.id = id; }
    emit(e, d) { this.send({ e, d }); }
    recv(m) { if (m.a) this._fire(m.e, m.d, (r) => this.send({ e: '__ack', a: m.a, d: r })); else this._fire(m.e, m.d); }
  }
  class IoServer extends Em {
    constructor() { super(); this.sockets = { sockets: new Map() }; IoServer.inst = this; }
    emit(e, d) { for (const s of this.sockets.sockets.values()) s.emit(e, d); }
    _connect(s) { this.sockets.sockets.set(s.id, s); this._fire('connection', s); }
    _disconnect(id) { const s = this.sockets.sockets.get(id); if (!s) return; this.sockets.sockets.delete(id); s._fire('disconnect'); }
  }
  class CSock extends Em {
    constructor() { super(); this.acks = {}; this.n = 0; }
    emit(e, d, cb) {
      const m = { e, d }; if (cb) { m.a = ++this.n; this.acks[m.a] = cb; }
      if (e === 'auth') { lastAuth = { ...d }; const ocb = cb; cb = (r) => { if (r && r.ok) lastAuth.mode = 'login'; ocb && ocb(r); }; m.a = ++this.n; this.acks[m.a] = cb; if (cb) { const retry = (n) => setTimeout(() => { if (this.acks[m.a] && n > 0) { route(m); retry(n - 1); } }, 4000); retry(3); } }
      route(m);
    }
    recv(m) { if (m.e === '__ack') { const f = this.acks[m.a]; delete this.acks[m.a]; f && f(m.d); } else this._fire(m.e, m.d); }
  }

  const sb = window.supabase.createClient(SB_URL, SB_KEY, { realtime: { params: { eventsPerSecond: 40 } } });
  const cid = hex(6), joinedAt = Date.now();
  const socket = new CSock();
  let ch, authority = null, ready = false, lastAuth = null, readyWaiters = [];
  // ---- hosted simulation (only when this browser is the authority) ----
  let sim = null; // {io, timers:Set, local:SSock, remote:Map, outbox:{}}
  async function loadDb() { const { data } = await sb.from('spire_kv').select('v').eq('k', WORLD).maybeSingle(); return data ? data.v : null; }
  async function saveDb(v) { await sb.from('spire_kv').upsert({ k: WORLD, v, updated_at: new Date().toISOString() }); }
  async function startSim() {
    const dbText = await loadDb();
    const timers = new Set();
    const si = (f, t) => { const id = setInterval(f, t); timers.add(id); return id; };
    const st = (f, t) => { const id = setTimeout(f, t); timers.add(id); return id; };
    let lastSaved = dbText, pendingSave = null, saveT = 0, s;
    const mods = {
      express: Object.assign(() => ({ use() {} }), { static: () => 0 }),
      http: { createServer: () => ({ listen: (p, cb) => cb && cb() }) },
      path: { join: (...a) => a.join('/') },
      fs: { readFileSync: () => { if (!dbText) throw new Error('empty'); return dbText; },
            writeFile: (f, d, cb) => { pendingSave = d; clearTimeout(saveT); saveT = setTimeout(() => s.flushSave(), 400); cb && cb(); } },
      'socket.io': { Server: IoServer },
      crypto: { randomBytes: (n) => ({ toString: () => hex(n) }), scryptSync: (pw, s) => ({ toString: () => hash(pw, s) }) },
    };
    const code = await (await fetch('server.js')).text();
    new Function('require', '__dirname', 'process', 'setInterval', 'setTimeout', code)((m) => mods[m], '.', { env: {} }, si, st);
    s = { io: IoServer.inst, timers, remote: new Map(), outbox: {}, flush: null };
    s.flushSave = async () => { if (pendingSave && pendingSave !== lastSaved) { const d = pendingSave; lastSaved = d; await saveDb(d); } };
    timers.add(setInterval(s.flushSave, 5000));
    // batch outgoing messages to remote players at ~12Hz, keeping only the newest 'state'
    timers.add(setInterval(() => {
      const o = s.outbox; s.outbox = {};
      if (Object.keys(o).length) ch.send({ type: 'broadcast', event: 's2c', payload: o });
      if (Date.now() - (s.hbT || 0) > 1000) { s.hbT = Date.now(); ch.send({ type: 'broadcast', event: 'hb', payload: { f: cid } }); }
    }, 80));
    // local player
    const local = new SSock(cid);
    local.send = (m) => queueMicrotask(() => socket.recv(m));
    s.local = local;
    s.io._connect(local);
    sim = s;
  }
  async function stopSim() {
    if (!sim) return;
    const s = sim; sim = null;
    for (const id of [...s.io.sockets.sockets.keys()]) s.io._disconnect(id); // triggers save()
    await s.flushSave();
    for (const t of s.timers) { clearInterval(t); clearTimeout(t); }
  }
  function remoteSock(id) {
    let r = sim.remote.get(id);
    if (!r) {
      r = new SSock(id);
      r.send = (m) => {
        if (!sim) return;
        const box = (sim.outbox[id] = sim.outbox[id] || []);
        if (m.e === 'state') { const i = box.findIndex((x) => x.e === 'state'); if (i >= 0) { box[i] = m; return; } }
        box.push(m);
      };
      sim.remote.set(id, r); sim.io._connect(r);
    }
    return r;
  }
  function route(m) {
    if (sim) sim.local.recv(m);
    else if (authority) ch.send({ type: 'broadcast', event: 'c2s', payload: { f: cid, m } });
  }
  // ---- channel & authority election ----
  let vis = document.visibilityState === 'visible';
  function track() { if (ch) ch.track({ cid, t: joinedAt, vis }); }
  document.addEventListener('visibilitychange', () => { vis = document.visibilityState === 'visible'; track(); });
  addEventListener('beforeunload', () => { if (sim) sim.flushSave(); });
  let electing = Promise.resolve();
  function elect() {
    const all = Object.values(ch.presenceState()).flat();
    if (!all.find((p) => p.cid === cid)) return;
    const alive = all.filter((p) => !dead.has(p.cid));
    const pool0 = alive.filter((p) => p.vis).length ? alive.filter((p) => p.vis) : alive;
    const pool = pool0.length ? pool0 : all;
    if (!settled) return;
    pool.sort((a, b) => a.t - b.t || (a.cid < b.cid ? -1 : 1));
    const next = pool[0].cid;
    // disconnect remote players that left
    if (sim) for (const id of [...sim.remote.keys()]) if (!all.find((p) => p.cid === id)) { sim.remote.delete(id); sim.io._disconnect(id); }
    if (next === authority) return;
    const prev = authority; authority = next; electedAt = Date.now();
    electing = electing.then(async () => {
      if (authority === cid && !sim) await new Promise((r) => setTimeout(r, prev ? 1500 : 0)).then(startSim);
      else if (authority !== cid && sim) await stopSim();
      if (!ready) { ready = true; readyWaiters.forEach((f) => f()); readyWaiters = []; }
      else if (lastAuth) { // host changed: silently log back in on the new host
        setTimeout(() => socket.emit('auth', lastAuth, (r) => { if (r && r.err) socket._fire('disconnect'); }), authority === cid ? 50 : 2500);
      }
    });
  }
  function connect() {
    if (ready) return Promise.resolve('ok');
    if (!ch) {
      ch = sb.channel('spire-' + WORLD, { config: { broadcast: { self: false }, presence: { key: cid } } });
      ch.on('broadcast', { event: 'c2s' }, ({ payload }) => { if (sim) remoteSock(payload.f).recv(payload.m); });
      ch.on('broadcast', { event: 's2c' }, ({ payload }) => { const box = payload[cid]; if (box) for (const m of box) socket.recv(m); });
      ch.on('presence', { event: 'sync' }, elect);
      ch.on('broadcast', { event: 'hb' }, ({ payload }) => { lastHb[payload.f] = Date.now(); dead.delete(payload.f); });
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') { track(); setTimeout(() => { settled = true; elect(); }, 2500); } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') connErr = 'Could not reach the game servers (' + status + ')'; });
    }
    return new Promise((res, rej) => { readyWaiters.push(() => res('ok')); setTimeout(() => { if (!ready) rej(new Error(connErr || 'Connection timed out. Check your internet and reload.')); }, 15000); });
  }
  let connErr = '', settled = false, electedAt = 0;
  const dead = new Set(), lastHb = {};
  setInterval(() => { if (!ch || !settled || !authority || authority === cid) return; const seen = Math.max(lastHb[authority] || 0, electedAt); if (Date.now() - seen > 4500) { dead.add(authority); elect(); } }, 1000);
  window.SpireNet = { socket, connect, get isSim() { return !!sim; } };
})();
