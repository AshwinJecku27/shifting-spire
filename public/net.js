// Runs the game server (server.js) inside the host player's browser and links
// friends to it peer-to-peer with PeerJS, so the game can live on GitHub Pages.
(function () {
  const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
  function hash(pw, salt) {
    let h1 = 0x811c9dc5, h2 = 0x1234567; const s = salt + ':' + pw;
    for (let r = 0; r < 3000; r++) for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c ^ (h1 >>> 7), 2246822519); }
    return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
  }
  class Em { constructor() { this.h = {}; } on(e, f) { (this.h[e] = this.h[e] || []).push(f); return this; } _fire(e, ...a) { (this.h[e] || []).forEach((f) => f(...a)); } }

  // server-side socket (one per connected player)
  class SSock extends Em {
    constructor(id) { super(); this.id = id; }
    emit(e, d) { this.send({ e, d }); }
    recv(m) { if (m.a) this._fire(m.e, m.d, (r) => this.send({ e: '__ack', a: m.a, d: r })); else this._fire(m.e, m.d); }
  }
  class IoServer extends Em {
    constructor() { super(); this.sockets = { sockets: new Map() }; IoServer.inst = this; }
    emit(e, d) { for (const s of this.sockets.sockets.values()) s.emit(e, d); }
    _connect(s) { this.sockets.sockets.set(s.id, s); this._fire('connection', s); }
    _disconnect(s) { if (!this.sockets.sockets.has(s.id)) return; this.sockets.sockets.delete(s.id); s._fire('disconnect'); }
  }
  // client-side socket used by index.html
  class CSock extends Em {
    constructor() { super(); this.acks = {}; this.n = 0; this.send = () => {}; }
    emit(e, d, cb) { const m = { e, d }; if (cb) { m.a = ++this.n; this.acks[m.a] = cb; } this.send(m); }
    recv(m) { if (m.e === '__ack') { const f = this.acks[m.a]; delete this.acks[m.a]; f && f(m.d); } else this._fire(m.e, m.d); }
  }

  const DBKEY = 'spire-db-';
  async function startServer(world) {
    const mods = {
      express: Object.assign(() => ({ use() {} }), { static: () => 0 }),
      http: { createServer: () => ({ listen: (p, cb) => cb && cb() }) },
      path: { join: (...a) => a.join('/') },
      fs: { readFileSync: () => { const v = localStorage.getItem(DBKEY + world); if (!v) throw new Error('empty'); return v; },
            writeFile: (f, d, cb) => { try { localStorage.setItem(DBKEY + world, d); } catch (e) {} cb && cb(); } },
      'socket.io': { Server: IoServer },
      crypto: { randomBytes: (n) => ({ toString: () => hex(n) }), scryptSync: (pw, s) => ({ toString: () => hash(pw, s) }) },
    };
    const code = await (await fetch('server.js')).text();
    new Function('require', '__dirname', 'process', code)((m) => mods[m], '.', { env: {} });
    return IoServer.inst;
  }

  const socket = new CSock();
  let peer = null, status = '';
  const pid = (w) => 'shiftspire-' + w.toLowerCase().replace(/[^a-z0-9-]/g, '');

  function host(world) {
    return new Promise((res, rej) => {
      peer = new Peer(pid(world), { debug: 0 });
      peer.on('open', async () => {
        const io = await startServer(world);
        // local player loopback
        const s = new SSock('host-' + hex(3));
        s.send = (m) => queueMicrotask(() => socket.recv(m));
        socket.send = (m) => queueMicrotask(() => s.recv(m));
        io._connect(s);
        peer.on('connection', (conn) => {
          const rs = new SSock(conn.peer);
          rs.send = (m) => { if (conn.open) try { conn.send(m); } catch (e) {} };
          conn.on('open', () => io._connect(rs));
          conn.on('data', (m) => rs.recv(m));
          conn.on('close', () => io._disconnect(rs));
          conn.on('error', () => io._disconnect(rs));
        });
        status = 'host'; res('host');
      });
      peer.on('error', (e) => rej(e));
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
    });
  }
  function join(world) {
    return new Promise((res, rej) => {
      peer = new Peer({ debug: 0 });
      peer.on('error', (e) => rej(e));
      peer.on('open', () => {
        const conn = peer.connect(pid(world), { reliable: true, serialization: 'json' });
        const t = setTimeout(() => rej({ type: 'peer-unavailable' }), 8000);
        conn.on('open', () => {
          clearTimeout(t);
          socket.send = (m) => { if (conn.open) conn.send(m); };
          conn.on('data', (m) => socket.recv(m));
          conn.on('close', () => socket._fire('disconnect'));
          status = 'join'; res('join');
        });
      });
    });
  }
  async function connect(world) {
    if (status) return status;
    world = (world || '').trim();
    if (!/^[a-zA-Z0-9-]{3,24}$/.test(world)) throw new Error('World name: 3-24 letters, numbers or dashes');
    try { return await join(world); }
    catch (e) {
      if (peer) peer.destroy();
      if (e && e.type === 'peer-unavailable') return await host(world);
      throw new Error('Network error: ' + (e.type || e.message || e));
    }
  }
  window.SpireNet = { socket, connect, get role() { return status; } };
})();
