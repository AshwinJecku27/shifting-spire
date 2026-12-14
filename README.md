# The Shifting Spire
Real-time multiplayer PvPvE dungeon (Node + Socket.io + 2.5D canvas). 10 rooms reshuffle every 5 minutes.

## Play with friends (no terminal)
**Option A: Render (free, permanent URL):** sign in at render.com → New → Blueprint → pick this repo → Deploy. Share the URL with friends.
**Option B: GitHub Codespaces:** Code → Codespaces → Create. The game starts on its own; in the Ports tab, port 3000 is public. Share that URL.

Local: `npm install && npm start`, then open http://localhost:3000

## Controls
WASD move · mouse aim · click attack · Space/right-click ability · Enter chat · I bag · click bag items to equip/use · right-click to drop.

## Rules
- Equipped gear is kept when you die. Backpack loot drops on the floor for others to take.
- Tier 5 rooms (💀) have World Bosses. They drop Swap Potions, which let you change class.
- PvP is on in every dungeon room except the Gatehouse Hallway.
