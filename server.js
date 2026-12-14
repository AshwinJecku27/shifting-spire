const express = require('express');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, 'public')));
app.use('/three', express.static(path.join(__dirname, 'node_modules/three')));
const PORT = process.env.PORT || 3000;

// ---------- persistence ----------
const DB_FILE = path.join(__dirname, 'data.json');
let db = { users: {} };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) {}
const saveDb = () => fs.writeFile(DB_FILE, JSON.stringify(db), () => {});
setInterval(saveDb, 15000);
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');

// ---------- constants ----------
const W = 1200, H = 800, WALL = 40, DOOR = 160;
const CLASSES = {
  warrior: { hp: 160, mp: 60, spd: 3.6, atk: 20, range: 80, cd: 450, kind: 'melee' },
  ranger: { hp: 110, mp: 80, spd: 4.0, atk: 13, range: 0, cd: 380, kind: 'arrow' },
  mage: { hp: 95, mp: 140, spd: 3.6, atk: 17, range: 0, cd: 520, kind: 'fire' },
  rogue: { hp: 115, mp: 70, spd: 4.6, atk: 11, range: 60, cd: 230, kind: 'melee' },
};
const OFFHAND = { warrior: 'Shield', ranger: 'Quiver', mage: 'Spell Book', rogue: 'Totem' };
const WEAPON = { warrior: 'Sword', ranger: 'Bow', mage: 'Staff', rogue: 'Daggers' };
const RAR = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];
const SLOTS = ['weapon', 'offhand', 'helmet', 'chest', 'legs'];
const PASSIVES = {
  weapon: [null, null, 'Keen: +10% crit', 'Vampiric: 8% lifesteal', 'Thunderstrike: hits chain lightning'],
  offhand: [null, null, 'Focus: +20% mana regen', 'Bulwark: -15% damage taken', 'Arcane Echo: abilities cost 0 mana 30% of the time'],
  helmet: [null, null, 'Insight: +25% XP', 'Third Eye: see all mobs on minimap', 'Necromancer: summons friendly skeletons'],
  chest: [null, null, 'Thick Hide: +20 HP', 'Troll Blood: passive HP regen', 'Phoenix: revive once per run'],
  legs: [null, null, 'Nimble: +8% speed', 'Windwalker: +18% speed', 'Blink Step: dash leaves a fire trail'],
};
const THEMES = [
  { id: 'crypt', name: 'The Overgrown Crypt', mobs: ['Skeleton', 'Zombie', 'Plague Bat'], boss: 'Lich King' },
  { id: 'magma', name: 'The Magma Foundry', mobs: ['Imp', 'Fire Demon', 'Slag Hound'], boss: 'Molten Tyrant' },
  { id: 'crystal', name: 'The Crystal Caverns', mobs: ['Shardling', 'Crystal Golem', 'Prism Eye'], boss: 'Geode Colossus' },
  { id: 'clock', name: 'The Clockwork Library', mobs: ['Gearling', 'Brass Sentinel', 'Tome Mimic'], boss: 'The Archivist' },
  { id: 'void', name: 'The Void Abyss', mobs: ['Voidling', 'Starspawn', 'Gazer'], boss: 'Maw of Stars' },
];
const rnd = (a, b) => a + Math.random() * (b - a);
const ri = (a, b) => Math.floor(rnd(a, b + 1));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => crypto.randomBytes(6).toString('hex');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function makeItem(tier, slot, cls) {
  slot = slot || pick(SLOTS);
  let r = 0, roll = Math.random() + tier * 0.12;
  if (roll > 1.25) r = 4; else if (roll > 1.0) r = 3; else if (roll > 0.8) r = 2; else if (roll > 0.55) r = 1;
  r = clamp(r, 0, 4);
  const p = 1 + r * 0.6 + tier * 0.25;
  const stats = {};
  if (slot === 'weapon') stats.atk = Math.round(4 * p);
  if (slot === 'offhand') { stats.atk = Math.round(2 * p); stats.mp = Math.round(10 * p); }
  if (slot === 'helmet') { stats.hp = Math.round(10 * p); stats.def = Math.round(1 * p); }
  if (slot === 'chest') { stats.hp = Math.round(18 * p); stats.def = Math.round(2 * p); }
  if (slot === 'legs') { stats.hp = Math.round(8 * p); stats.def = Math.round(1 * p); }
  const base = slot === 'weapon' ? WEAPON[cls] || pick(Object.values(WEAPON)) : slot === 'offhand' ? OFFHAND[cls] || pick(Object.values(OFFHAND))
    : { helmet: 'Helm', chest: 'Chestplate', legs: 'Leggings' }[slot];
  const adj = [['Rusty', 'Worn', 'Plain'], ['Sturdy', 'Fine', 'Polished'], ['Gleaming', 'Runed', 'Valiant'], ['Infernal', 'Arcane', 'Royal'], ['Godforged', 'Starborn', 'Mythic']][r];
  return { id: uid(), type: 'gear', slot, rarity: r, name: `${pick(adj)} ${base}`, stats, passive: PASSIVES[slot][r] };
}
const swapPotion = () => ({ id: uid(), type: 'potion', rarity: 4, name: 'Swap Potion', passive: 'Drink to change your class' });
const hpPotion = () => ({ id: uid(), type: 'heal', rarity: 1, name: 'Health Potion', passive: 'Restores 60% HP' });
function starterGear(cls) {
  const g = {};
  for (const s of SLOTS) { const it = makeItem(0, s, cls); it.rarity = 0; it.passive = null; it.name = 'Starter ' + it.name.split(' ').slice(1).join(' '); g[s] = it; }
  return g;
}

// ---------- world ----------
const COLS = 5, ROWS = 2;
const rooms = {}; // id -> room
const cells = new Array(10); // cell -> roomId
let conns = new Set(); // "a-b" cell pairs
let shiftAt = Date.now() + 300000, shiftCount = 0;

function newRoom(cell) {
  const col = cell % COLS;
  let theme, tier;
  if (cell === 0) { theme = { id: 'hall', name: 'Gatehouse Hallway', mobs: [], boss: null }; tier = 0; }
  else if (cell === 5) { theme = THEMES[0]; tier = 1; }
  else { theme = pick(THEMES); tier = clamp(col + ri(0, 1), 1, 5); if (col === 4) tier = 5; }
  const r = { id: uid(), cell, theme: theme.id, themeName: theme.name, tier, mobs: [], items: [], proj: [], fx: [], bossSpawned: false, respawnT: 0, pillars: [] };
  const np = cell === 0 ? 0 : ri(2, 5);
  for (let i = 0; i < np; i++) r.pillars.push({ x: rnd(200, W - 200), y: rnd(180, H - 180), r: ri(26, 40) });
  rooms[r.id] = r;
  if (theme.mobs.length) for (let i = 0; i < 3 + tier; i++) spawnMob(r, theme);
  if (tier === 5 && theme.boss) spawnMob(r, theme, true);
  return r;
}
function spawnMob(r, theme, boss) {
  theme = theme || THEMES.find((t) => t.id === r.theme);
  if (!theme || !theme.mobs.length) return;
  const t = r.tier, k = ri(0, 2);
  const hp = boss ? 900 + t * 200 : (30 + t * 28) * (k === 1 ? 1.6 : 1);
  r.mobs.push({ id: uid(), name: boss ? theme.boss : theme.mobs[k], kind: k, boss: !!boss, x: rnd(300, W - 150), y: rnd(150, H - 150), hp, maxHp: hp,
    dmg: boss ? 22 + t * 3 : 5 + t * 3.5, spd: boss ? 1.9 : 1.4 + t * 0.2 + (k === 2 ? 0.8 : 0), r: boss ? 46 : k === 1 ? 26 : 18, cd: 0, shootCd: rnd(1000, 3000), hitT: 0 });
}
function buildConns() {
  conns = new Set();
  const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const nb = (c) => { const x = c % COLS, y = Math.floor(c / COLS), o = []; if (x > 0) o.push(c - 1); if (x < COLS - 1) o.push(c + 1); if (y > 0) o.push(c - COLS); if (y < ROWS - 1) o.push(c + COLS); return o; };
  conns.add(key(0, 5)); conns.add(key(0, 1));
  const seen = new Set([0, 5, 1]); const front = [0, 5, 1];
  while (seen.size < 10) {
    const a = pick(front), opts = nb(a).filter((n) => !seen.has(n));
    if (!opts.length) { front.splice(front.indexOf(a), 1); continue; }
    const b = pick(opts); conns.add(key(a, b)); seen.add(b); front.push(b);
  }
  for (let c = 0; c < 10; c++) for (const n of nb(c)) if (Math.random() < 0.3) conns.add(key(c, n));
}
function doorsOf(cell) {
  const d = {}, x = cell % COLS, y = Math.floor(cell / COLS);
  const has = (b) => conns.has(cell < b ? `${cell}-${b}` : `${b}-${cell}`);
  if (x > 0 && has(cell - 1)) d.w = cell - 1;
  if (x < COLS - 1 && has(cell + 1)) d.e = cell + 1;
  if (y > 0 && has(cell - COLS)) d.n = cell - COLS;
  if (y < ROWS - 1 && has(cell + COLS)) d.s = cell + COLS;
  if (cell === 0) d.w = 'town';
  return d;
}
const town = { id: 'town', cell: -1, theme: 'town', themeName: 'Spireside Town', tier: 0, mobs: [], items: [], proj: [], fx: [], pillars: [{ x: 600, y: 230, r: 60 }] };
rooms.town = town;
for (let c = 0; c < 10; c++) cells[c] = newRoom(c).id;
buildConns();

function shift() {
  shiftCount++;
  for (let c = 2; c < 10; c++) {
    if (c === 5) continue;
    const old = rooms[cells[c]];
    const nr = newRoom(c);
    nr.items = old.items.slice(0, 30); // dropped loot survives the shift
    cells[c] = nr.id;
    for (const p of Object.values(players)) if (p.room === old.id) { p.room = nr.id; p.x = W / 2; p.y = H / 2; }
    delete rooms[old.id];
  }
  buildConns();
  shiftAt = Date.now() + 300000;
  io.emit('shifted', { count: shiftCount });
}

// ---------- players ----------
const players = {}; // socketId -> player
function statsOf(p) {
  const c = CLASSES[p.cls], s = { atk: c.atk + p.level * 2, hp: c.hp + p.level * 10, mp: c.mp + p.level * 3, def: 0, spd: c.spd, pas: new Set() };
  for (const k of SLOTS) { const it = p.equip[k]; if (!it) continue; for (const st in it.stats) s[st] += it.stats[st]; if (it.passive) s.pas.add(it.passive.split(':')[0]); }
  if (s.pas.has('Thick Hide')) s.hp += 20;
  if (s.pas.has('Nimble')) s.spd *= 1.08;
  if (s.pas.has('Windwalker')) s.spd *= 1.18;
  return s;
}
function pub(p) {
  return { id: p.sid, name: p.name, cls: p.cls, level: p.level, x: p.x, y: p.y, hp: p.hp, maxHp: p.st.hp, mp: p.mp, maxMp: p.st.mp, aim: p.aim, atkT: p.atkT, hitT: p.hitT, dead: p.dead };
}
function sendSelf(sock, p) {
  sock.emit('self', { name: p.name, cls: p.cls, level: p.level, xp: p.xp, xpNext: xpNext(p.level), equip: p.equip, backpack: p.backpack, st: { ...p.st, pas: [...p.st.pas] }, playtime: p.playtime, kills: p.kills });
}
const xpNext = (l) => 50 + l * l * 25;
function save(p) {
  const u = db.users[p.name.toLowerCase()];
  if (!u) return;
  Object.assign(u, { cls: p.cls, level: p.level, xp: p.xp, equip: p.equip, backpack: p.backpack, playtime: p.playtime, kills: p.kills });
}
function respawn(p) {
  p.room = 'town'; p.x = 300 + rnd(-40, 40); p.y = 400 + rnd(-40, 40); p.hp = p.st.hp; p.mp = p.st.mp; p.dead = false; p.phoenix = true;
}
function gainXp(p, n) {
  if (p.st.pas.has('Insight')) n *= 1.25;
  p.xp += Math.round(n);
  while (p.xp >= xpNext(p.level)) { p.xp -= xpNext(p.level); p.level++; p.st = statsOf(p); p.hp = p.st.hp; fx(rooms[p.room], 'lvl', p.x, p.y, 'LEVEL UP!'); }
  p.dirty = true;
}
function fx(room, type, x, y, text, color) { if (room) room.fx.push({ type, x, y, text, color, t: Date.now() }); }

function damagePlayer(p, amt, src) {
  if (p.dead || p.room === 'town') return;
  amt = Math.max(1, amt - p.st.def * 0.5);
  if (p.st.pas.has('Bulwark')) amt *= 0.85;
  p.hp -= amt; p.hitT = Date.now();
  fx(rooms[p.room], 'dmg', p.x, p.y - 30, Math.round(amt), '#ff4d6d');
  if (p.hp <= 0) {
    if (p.st.pas.has('Phoenix') && p.phoenix) { p.phoenix = false; p.hp = p.st.hp * 0.5; fx(rooms[p.room], 'lvl', p.x, p.y, 'PHOENIX!'); return; }
    killPlayer(p, src);
  }
}
function killPlayer(p, src) {
  const room = rooms[p.room];
  p.dead = true;
  for (const it of p.backpack) room.items.push({ ...it, x: p.x + rnd(-50, 50), y: p.y + rnd(-50, 50) });
  p.backpack = []; p.dirty = true;
  io.emit('chat', { sys: true, text: `${p.name} was slain${src ? ' by ' + src : ''} in ${room.themeName}!` });
  fx(room, 'lvl', p.x, p.y, 'K.O.!');
  setTimeout(() => { respawn(p); p.dirty = true; }, 2500);
}
function damageMob(room, m, amt, owner) {
  if (m.hp <= 0) return;
  let crit = owner && owner.st.pas.has('Keen') && Math.random() < 0.1;
  if (Math.random() < 0.08) crit = true;
  if (crit) amt *= 2;
  m.hp -= amt; m.hitT = Date.now();
  fx(room, 'dmg', m.x, m.y - m.r - 10, Math.round(amt) + (crit ? '!' : ''), crit ? '#ffd60a' : '#fff');
  if (owner && owner.st.pas.has('Vampiric')) owner.hp = Math.min(owner.st.hp, owner.hp + amt * 0.08);
  if (m.hp <= 0) {
    if (m.friendly) return;
    if (owner) { owner.kills++; gainXp(owner, (10 + room.tier * 12) * (m.boss ? 15 : 1)); }
    const drops = m.boss ? 4 : Math.random() < 0.35 + room.tier * 0.05 ? 1 : 0;
    for (let i = 0; i < drops; i++) room.items.push({ ...makeItem(room.tier + (m.boss ? 2 : 0), null, owner && owner.cls), x: m.x + rnd(-40, 40), y: m.y + rnd(-40, 40) });
    if (Math.random() < 0.12) room.items.push({ ...hpPotion(), x: m.x, y: m.y });
    if (m.boss) { room.items.push({ ...swapPotion(), x: m.x, y: m.y }); io.emit('chat', { sys: true, text: `⚔ ${owner ? owner.name : 'Someone'} slew the WORLD BOSS ${m.name}! A Swap Potion dropped!` }); }
  }
}
function hitPlayerPvP(room, target, amt, owner) {
  if (target === owner || target.dead || room.id === 'town' || room.tier === 0) return;
  damagePlayer(target, amt * 0.6, owner.name);
  if (target.dead) { gainXp(owner, 40); owner.kills++; }
}

function attack(p, ability) {
  const room = rooms[p.room];
  if (p.dead || room.id === 'town') return;
  const now = Date.now(), c = CLASSES[p.cls], st = p.st, ax = Math.cos(p.aim), ay = Math.sin(p.aim);
  const cost = (n) => { if (st.pas.has('Arcane Echo') && Math.random() < 0.3) return true; if (p.mp < n) return false; p.mp -= n; return true; };
  const others = Object.values(players).filter((o) => o.room === p.room && o !== p && !o.dead);
  const meleeHit = (range, arc, dmg) => {
    for (const m of room.mobs) { if (m.friendly) continue; const d = dist(p, m), a = Math.atan2(m.y - p.y, m.x - p.x); let da = Math.abs(((a - p.aim + Math.PI * 3) % (Math.PI * 2)) - Math.PI); if (d < range + m.r && da < arc) { damageMob(room, m, dmg, p); chain(m); } }
    for (const o of others) { const d = dist(p, o), a = Math.atan2(o.y - p.y, o.x - p.x); let da = Math.abs(((a - p.aim + Math.PI * 3) % (Math.PI * 2)) - Math.PI); if (d < range + 20 && da < arc) hitPlayerPvP(room, o, dmg, p); }
  };
  const chain = (m) => {
    if (!st.pas.has('Thunderstrike') || Math.random() > 0.35) return;
    const t = room.mobs.find((n) => n !== m && !n.friendly && n.hp > 0 && dist(n, m) < 200);
    if (t) { damageMob(room, t, st.atk * 0.7, p); fx(room, 'zap', m.x, m.y, '', `${t.x},${t.y}`); }
  };
  const shoot = (ang, kind, dmg, speed, life) => room.proj.push({ id: uid(), x: p.x + Math.cos(ang) * 24, y: p.y + Math.sin(ang) * 24, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, kind, dmg, owner: p.sid, life: life || 70, chain });
  if (!ability) {
    if (now - p.lastAtk < c.cd) return;
    p.lastAtk = now; p.atkT = now;
    if (c.kind === 'melee') { meleeHit(c.range, p.cls === 'warrior' ? 1.1 : 0.8, st.atk); fx(room, 'slash', p.x + ax * 40, p.y + ay * 40, '', p.aim); }
    else if (c.kind === 'arrow') shoot(p.aim, 'arrow', st.atk, 13);
    else { if (!cost(4)) return; shoot(p.aim, 'fire', st.atk, 9); }
  } else {
    if (now - p.lastAbil < 1500) return;
    if (p.cls === 'warrior') { if (!cost(25)) return; meleeHit(130, Math.PI, st.atk * 1.8); fx(room, 'ring', p.x, p.y, '', 130); }
    if (p.cls === 'ranger') { if (!cost(25)) return; for (let i = -3; i <= 3; i++) shoot(p.aim + i * 0.12, 'arrow', st.atk * 0.9, 13); }
    if (p.cls === 'mage') { if (!cost(35)) return; for (let i = 0; i < 12; i++) shoot((i / 12) * Math.PI * 2, 'fire', st.atk * 1.2, 8, 40); fx(room, 'ring', p.x, p.y, '', 90); }
    if (p.cls === 'rogue') {
      if (!cost(15)) return;
      const ox = p.x, oy = p.y;
      p.x = clamp(p.x + ax * 220, WALL + 20, W - WALL - 20); p.y = clamp(p.y + ay * 220, WALL + 20, H - WALL - 20);
      meleeHit(90, Math.PI, st.atk * 2);
      fx(room, 'dash', ox, oy, '', `${p.x},${p.y}`);
    }
    if (st.pas.has('Blink Step')) for (let i = 0; i < 6; i++) room.proj.push({ id: uid(), x: p.x - ax * i * 30, y: p.y - ay * i * 30, vx: 0, vy: 0, kind: 'flame', dmg: st.atk * 0.3, owner: p.sid, life: 60, pierce: true });
    p.lastAbil = now; p.atkT = now;
  }
}

// ---------- sockets ----------
io.on('connection', (sock) => {
  let p = null;
  sock.on('auth', ({ name, pw, mode, cls }, cb) => {
    name = String(name || '').trim().slice(0, 16); pw = String(pw || '');
    if (!/^[\w-]{3,16}$/.test(name) || pw.length < 3) return cb({ err: 'Name 3-16 letters/numbers, password 3+ chars' });
    const key = name.toLowerCase();
    let u = db.users[key];
    if (mode === 'register') {
      if (u) return cb({ err: 'Name taken' });
      if (!CLASSES[cls]) return cb({ err: 'Pick a class' });
      const salt = crypto.randomBytes(16).toString('hex');
      u = db.users[key] = { name, salt, hash: hashPw(pw, salt), cls, level: 1, xp: 0, equip: starterGear(cls), backpack: [hpPotion(), hpPotion()], playtime: 0, kills: 0, created: Date.now() };
      saveDb();
    } else {
      if (!u || hashPw(pw, u.salt) !== u.hash) return cb({ err: 'Wrong name or password' });
    }
    if (Object.values(players).some((o) => o.name === u.name)) return cb({ err: 'Already logged in elsewhere' });
    p = { sid: sock.id, name: u.name, cls: u.cls, level: u.level, xp: u.xp, equip: u.equip, backpack: u.backpack, playtime: u.playtime || 0, kills: u.kills || 0,
      aim: 0, input: { dx: 0, dy: 0 }, lastAtk: 0, lastAbil: 0, atkT: 0, hitT: 0, dead: false, dirty: true, joined: Date.now(), summonCd: 0 };
    p.st = statsOf(p); respawn(p);
    players[sock.id] = p;
    cb({ ok: true, id: sock.id });
    io.emit('chat', { sys: true, text: `${p.name} the ${p.cls} entered the Spire.` });
  });
  sock.on('input', (d) => { if (!p) return; p.input.dx = clamp(+d.dx || 0, -1, 1); p.input.dy = clamp(+d.dy || 0, -1, 1); if (isFinite(d.aim)) p.aim = +d.aim; if (d.atk) attack(p, false); if (d.abil) attack(p, true); });
  sock.on('equip', (id) => {
    if (!p) return;
    const i = p.backpack.findIndex((it) => it.id === id); if (i < 0) return;
    const it = p.backpack[i];
    if (it.type === 'gear') { const old = p.equip[it.slot]; p.equip[it.slot] = it; p.backpack.splice(i, 1); if (old) p.backpack.push(old); }
    else if (it.type === 'heal') { p.hp = Math.min(p.st.hp, p.hp + p.st.hp * 0.6); p.backpack.splice(i, 1); }
    else if (it.type === 'potion') return;
    const hpR = p.hp / p.st.hp; p.st = statsOf(p); p.hp = Math.min(p.st.hp, Math.max(1, hpR * p.st.hp)); p.dirty = true;
  });
  sock.on('swap', ({ id, cls }) => {
    if (!p || !CLASSES[cls]) return;
    const i = p.backpack.findIndex((it) => it.id === id && it.type === 'potion'); if (i < 0) return;
    p.backpack.splice(i, 1); p.cls = cls; p.st = statsOf(p); p.hp = p.st.hp; p.mp = p.st.mp; p.dirty = true;
    io.emit('chat', { sys: true, text: `${p.name} drank a Swap Potion and became a ${cls}!` });
  });
  sock.on('drop', (id) => {
    if (!p || p.dead) return;
    const i = p.backpack.findIndex((it) => it.id === id); if (i < 0) return;
    const [it] = p.backpack.splice(i, 1); rooms[p.room].items.push({ ...it, x: p.x + 50, y: p.y, noPick: Date.now() + 2000 }); p.dirty = true;
  });
  sock.on('chat', (t) => { if (p && typeof t === 'string' && t.trim()) io.emit('chat', { name: p.name, text: t.slice(0, 140) }); });
  sock.on('disconnect', () => {
    if (!p) return;
    p.playtime += Date.now() - p.joined; save(p); saveDb();
    delete players[sock.id];
    io.emit('chat', { sys: true, text: `${p.name} left.` });
  });
});

// ---------- game loop ----------
let last = Date.now();
setInterval(() => {
  const now = Date.now(), dt = Math.min(3, (now - last) / 33); last = now;
  if (now >= shiftAt) shift();
  for (const p of Object.values(players)) {
    if (p.dead) continue;
    const room = rooms[p.room];
    let { dx, dy } = p.input; const l = Math.hypot(dx, dy) || 1;
    p.x += (dx / l) * p.st.spd * dt * 1.6; p.y += (dy / l) * p.st.spd * dt * 1.6;
    for (const pl of room.pillars) { const d = dist(p, pl), m = pl.r + 18; if (d < m && d > 0) { p.x = pl.x + ((p.x - pl.x) / d) * m; p.y = pl.y + ((p.y - pl.y) / d) * m; } }
    // doors
    const doors = room.id === 'town' ? { e: 0 } : doorsOf(room.cell);
    const inDoorY = Math.abs(p.y - H / 2) < DOOR / 2, inDoorX = Math.abs(p.x - W / 2) < DOOR / 2;
    let go = null;
    if (p.x < WALL + 20 && inDoorY && doors.w !== undefined) go = ['w', doors.w];
    else if (p.x > W - WALL - 20 && inDoorY && doors.e !== undefined) go = ['e', doors.e];
    else if (p.y < WALL + 20 && inDoorX && doors.n !== undefined) go = ['n', doors.n];
    else if (p.y > H - WALL - 20 && inDoorX && doors.s !== undefined) go = ['s', doors.s];
    if (go) {
      const dest = go[1] === 'town' ? 'town' : cells[go[1]];
      p.room = dest;
      if (go[0] === 'w') { p.x = W - WALL - 40; p.y = H / 2; } if (go[0] === 'e') { p.x = WALL + 40; p.y = H / 2; }
      if (go[0] === 'n') { p.y = H - WALL - 40; p.x = W / 2; } if (go[0] === 's') { p.y = WALL + 40; p.x = W / 2; }
      p.dirty = true; continue;
    }
    p.x = clamp(p.x, WALL + 16, W - WALL - 16); p.y = clamp(p.y, WALL + 16, H - WALL - 16);
    // regen
    p.mp = Math.min(p.st.mp, p.mp + 0.12 * dt * (p.st.pas.has('Focus') ? 1.2 : 1));
    const regen = room.id === 'town' ? 1.5 : p.st.pas.has('Troll Blood') ? 0.12 : 0.02;
    p.hp = Math.min(p.st.hp, p.hp + regen * dt);
    // pick up
    for (let i = room.items.length - 1; i >= 0; i--) {
      const it = room.items[i];
      if ((it.noPick || 0) < now && dist(p, it) < 34 && p.backpack.length < 20) { room.items.splice(i, 1); const { x, y, noPick, ...clean } = it; p.backpack.push(clean); p.dirty = true; fx(room, 'dmg', p.x, p.y - 40, '+' + clean.name, ['#fff', '#7CFC00', '#4cc9f0', '#c77dff', '#ffb703'][clean.rarity]); }
    }
    // necromancer skeleton
    if (p.st.pas.has('Necromancer') && room.tier > 0 && now > p.summonCd && room.mobs.filter((m) => m.friendly && m.owner === p.sid).length < 2) {
      p.summonCd = now + 8000;
      room.mobs.push({ id: uid(), name: 'Skelly Pal', friendly: true, owner: p.sid, kind: 0, x: p.x + 30, y: p.y, hp: 80, maxHp: 80, dmg: p.st.atk * 0.6, spd: 3, r: 16, cd: 0, hitT: 0, life: now + 30000 });
    }
    if (p.dirty) { const s = io.sockets.sockets.get(p.sid); if (s) sendSelf(s, p); p.dirty = false; }
  }
  for (const room of Object.values(rooms)) {
    const ps = Object.values(players).filter((p) => p.room === room.id && !p.dead);
    if (!ps.length && room.id !== 'town') { room.proj = []; continue; }
    // mobs
    for (const m of room.mobs) {
      if (m.hp <= 0) continue;
      if (m.friendly) {
        if (now > m.life || !players[m.owner] || players[m.owner].room !== room.id) { m.hp = 0; continue; }
        const t = room.mobs.filter((e) => !e.friendly && e.hp > 0).sort((a, b) => dist(a, m) - dist(b, m))[0];
        const goal = t || players[m.owner];
        const d = dist(m, goal);
        if (d > (t ? m.r + t.r : 60)) { m.x += ((goal.x - m.x) / d) * m.spd * dt; m.y += ((goal.y - m.y) / d) * m.spd * dt; }
        else if (t && now > m.cd) { m.cd = now + 700; damageMob(room, t, m.dmg, players[m.owner]); }
        continue;
      }
      const t = ps.sort((a, b) => dist(a, m) - dist(b, m))[0];
      if (!t || dist(t, m) > 520) { m.x += Math.sin(now / 900 + m.x) * 0.5; continue; }
      const d = dist(m, t);
      if (d > m.r + 16) { m.x += ((t.x - m.x) / d) * m.spd * dt; m.y += ((t.y - m.y) / d) * m.spd * dt; }
      else if (now > m.cd) { m.cd = now + 900; damagePlayer(t, m.dmg, m.name); }
      if ((m.kind === 2 || m.boss) && room.tier >= 2) {
        m.shootCd -= 33 * dt;
        if (m.shootCd <= 0) {
          m.shootCd = m.boss ? 900 : rnd(2200, 3600);
          const n = m.boss ? 10 : 1, a0 = Math.atan2(t.y - m.y, t.x - m.x);
          for (let i = 0; i < n; i++) { const a = m.boss ? a0 + (i / n) * Math.PI * 2 : a0; room.proj.push({ id: uid(), x: m.x, y: m.y, vx: Math.cos(a) * 6, vy: Math.sin(a) * 6, kind: 'enemy', theme: room.theme, dmg: m.dmg * 0.7, owner: null, src: m.name, life: 90 }); }
        }
      }
      for (const pl of room.pillars) { const dd = dist(m, pl), mm = pl.r + m.r; if (dd < mm && dd > 0) { m.x = pl.x + ((m.x - pl.x) / dd) * mm; m.y = pl.y + ((m.y - pl.y) / dd) * mm; } }
      m.x = clamp(m.x, WALL + m.r, W - WALL - m.r); m.y = clamp(m.y, WALL + m.r, H - WALL - m.r);
    }
    room.mobs = room.mobs.filter((m) => m.hp > 0);
    // respawn trickle
    if (room.tier > 0 && now > room.respawnT && room.mobs.filter((m) => !m.friendly).length < 2 + room.tier) { room.respawnT = now + 9000; spawnMob(room); }
    // projectiles
    for (const pr of room.proj) {
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.life -= dt;
      if (pr.x < WALL || pr.x > W - WALL || pr.y < WALL || pr.y > H - WALL || room.pillars.some((pl) => dist(pr, pl) < pl.r)) pr.life = 0;
      if (pr.life <= 0) continue;
      if (pr.owner) {
        const owner = players[pr.owner];
        const m = room.mobs.find((m) => !m.friendly && m.hp > 0 && dist(m, pr) < m.r + 8);
        if (m && owner) { damageMob(room, m, pr.dmg * (pr.pierce ? 0.1 : 1), owner); if (pr.chain) pr.chain(m); if (!pr.pierce) pr.life = 0; continue; }
        const o = ps.find((o) => o.sid !== pr.owner && dist(o, pr) < 22);
        if (o && owner && !pr.pierce) { hitPlayerPvP(room, o, pr.dmg, owner); pr.life = 0; }
      } else {
        const o = ps.find((o) => dist(o, pr) < 22);
        if (o) { damagePlayer(o, pr.dmg, pr.src); pr.life = 0; }
      }
    }
    room.proj = room.proj.filter((p) => p.life > 0);
    room.fx = room.fx.filter((f) => now - f.t < 50);
  }
  // broadcast per player
  const mini = { cells: cells.map((id, c) => ({ c, theme: rooms[id].theme, tier: rooms[id].tier, name: rooms[id].themeName, boss: rooms[id].mobs.some((m) => m.boss) })), conns: [...conns] };
  for (const p of Object.values(players)) {
    const s = io.sockets.sockets.get(p.sid); if (!s) continue;
    const room = rooms[p.room];
    s.emit('state', {
      t: now, shiftIn: shiftAt - now, room: { id: room.id, cell: room.cell, theme: room.theme, name: room.themeName, tier: room.tier, pillars: room.pillars, doors: room.id === 'town' ? { e: 0 } : doorsOf(room.cell) },
      me: pub(p), players: Object.values(players).filter((o) => o.room === p.room).map(pub),
      mobs: room.mobs.map((m) => ({ id: m.id, n: m.name, k: m.kind, b: m.boss, f: m.friendly, x: Math.round(m.x), y: Math.round(m.y), hp: m.hp, mh: m.maxHp, r: m.r, h: m.hitT })),
      items: room.items.map((i) => ({ id: i.id, x: i.x, y: i.y, r: i.rarity, n: i.name, ty: i.type })),
      proj: room.proj.map((q) => ({ id: q.id, x: q.x, y: q.y, k: q.kind, a: Math.atan2(q.vy, q.vx) })),
      fx: room.fx, mini, online: Object.values(players).map((o) => ({ n: o.name, c: o.cls, cell: rooms[o.room] ? rooms[o.room].cell : -1, l: o.level })),
    });
  }
}, 33);
setInterval(() => { for (const p of Object.values(players)) { p.playtime += Date.now() - p.joined; p.joined = Date.now(); save(p); p.dirty = true; } saveDb(); }, 10000);

server.listen(PORT, () => console.log(`The Shifting Spire is open on http://localhost:${PORT}`));
