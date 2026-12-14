# The Shifting Spire
Real-time multiplayer PvPvE dungeon (Node + Socket.io + 2.5D canvas). 10 rooms reshuffle every 5 minutes.

## Play now
**https://ashwinjecku27.github.io/shifting-spire/**

Everyone types the same **world name**. The first person in becomes the host: the game server runs in their browser tab, and the world (accounts and gear) is saved in that browser. Friends connect to the host peer-to-peer. The host's tab must stay open and in front. Use the same host browser each time to keep progress.

To update the site, copy `public/`, `server.js`, `node_modules/peerjs/dist/peerjs.min.js` and `three` (build + examples/jsm) to the `gh-pages` branch.

## Dedicated server (optional)
**Option A: Render (free, permanent URL):** sign in at render.com → New → Blueprint → pick this repo → Deploy. Share the URL with friends.
**Option B: GitHub Codespaces:** Code → Codespaces → Create. The game starts on its own; in the Ports tab, port 3000 is public. Share that URL.

Local: `npm install && npm start`, then open http://localhost:3000

## Controls
WASD move · mouse aim · click attack · Space/right-click ability · Enter chat · I bag · click bag items to equip/use · right-click to drop.

## Rules
- Equipped gear is kept when you die. Backpack loot drops on the floor for others to take.
- Tier 5 rooms (💀) have World Bosses. They drop Swap Potions, which let you change class.
- PvP is on in every dungeon room except the Gatehouse Hallway.
