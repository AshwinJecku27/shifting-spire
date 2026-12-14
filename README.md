# The Shifting Spire
Real-time multiplayer PvPvE dungeon (Node + Socket.io + 2.5D canvas). 10 rooms reshuffle every 5 minutes.

## Play now
**https://ashwinjecku27.github.io/shifting-spire/**

Accounts and the world are saved in Supabase (table `spire_kv`). Everyone connects through Supabase Realtime over secure websockets (port 443), so it works on strict networks. Nobody hosts: the game simulation runs on its own in one connected player's browser, and if that player leaves it moves to someone else.

Deploys run automatically: every push to this branch (or `main`) runs `.github/workflows/deploy.yml`, which builds the site and publishes it to the `gh-pages` branch. You can also start it from the Actions tab: Deploy to GitHub Pages, then Run workflow.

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
