# The Collapse

A party game for one machine or over the network. Launchers send boulders, wrecking balls, logs, barrel bombs, scatter rocks, crate stacks and ram cars down a ramp and off a jump into a block tower. Everyone standing on top tries to keep their footing. The last one standing wins the round, and if the timer runs out first, whoever is highest up wins.

Each round picks one of sixteen towers: The Block, Ziggurat, Castle, Staircase, Ruins, Arcade (two storeys of arches), Stilts (a house on a platform held up by legs), Twin Towers (joined by a bridge), Three Towers (a tall middle tower with railed bridges to two shorter ones), Sky Ring (four corner towers bridged into a ring round an open courtyard, with a second bridge between the taller back pair), Stepping Towers (four slim towers, each taller than the last, bridged roof to roof), Pagoda (tiers of colonnades and decks), Skyscraper (five open floors), Aqueduct (three tiers of arches), Keep (turrets round a tall central keep) and Lighthouse (a striped tower on a round podium with a lit lantern room). Each has its own colour scheme, with lit windows, band courses, corner stones and pennants that fall with their blocks. They're built from cubes, pillars, beams and deck planks in sandstone, light wood that's easy to knock loose, and heavy steel. You can lock a tower in Settings.

The tower stands on its own cliff-sided island, across a channel from the ramp and the crowd on the mainland. Towers are tall, up to about 16 m. Most sit on steel legs with a top that's wider than the legs, so there's room to spread out at the start. Anything knocked off the tower drops into the ocean, floats for a while, gets carried out to sea by the current and sinks.

The round's winner earns stars (3 for the last one standing, 2 for the launcher with the most knockouts). Spend them on the results screen on power-ups for the next round: Heavy boots, Spring legs, Quick feet and Second wind on the tower; Heavy load, Fast reload and Big shot on the ramp. Bots shop too. The match leader wears a crown.

Part of **Cadieux Creations**. Install and update it from the launcher ([zacadieux/Game-Launcher](https://github.com/zacadieux/Game-Launcher)), or grab a Linux build from [Releases](https://github.com/zacadieux/the-collapse/releases).

Built with Three.js 0.160 and cannon-es 0.20. The desktop app is Electron.

## Modes
- **Hold the tower:** you're on top with a crowd of bots while two bot launchers come for you.
- **Run the ramp:** you launch against a bot rival and score a point for every knockout.
- **Two players:** split screen on one keyboard, or two gamepads. P1 holds the tower and P2 runs the ramp.
- **Online:** up to 8 people over the network, with bots in the empty spots. Up to two can run the ramp.

## Online play
**Room codes (over the internet):** one player picks Online, then *Host with a code*, and gets a 4-letter room code. Friends pick Online, type the code under *Join with a code* and press Join. This goes through the online server (`server/`, see below), so nobody needs to forward ports. Tick *List it under Open games* when hosting and your game shows up under *Open games* for anyone to join, no code needed.

**On your network, by address:** one player hosts from the desktop app: Online, then Host. Their game runs the match and starts a small relay server on port 7777 (you can change it). Everyone else picks Online, types the host's address (like `192.168.1.20:7777`) and joins. The lobby shows who's in. Each player picks the tower or the ramp, and the host starts the match. Round length, match target, difficulty and bot count come from the host's settings.

On the same Wi-Fi or LAN, use the host's local address, which the lobby shows. Over the internet, the host forwards the port on their router, or everyone joins a shared network such as Tailscale or ZeroTier. If the host's firewall is on (`sudo ufw status`), allow the port: `sudo ufw allow 7777/tcp`.

People who join mid-match watch until the next match. If someone leaves, a bot takes over for them. Online play needs the desktop app; the browser version can't open game connections.

The relay also runs on its own (`node relay.js 7777`, plain Node with no dependencies), for example on a server everyone can reach.

### The online server
`server/` is the room-code server and tower gallery: `server/relay.js` (the same relay the desktop app uses, plus HTTP long polling for web hosts that don't let WebSockets in, room codes and the gallery) and `server/index.js`, which listens on `$PORT`. Deploy the `server/` folder as a Node.js app (start command `npm start`, no dependencies). The game talks to `https://collapse.cadicarp.com` by default; set `server` in the saved settings to point it elsewhere. Gallery towers are kept in `server/data/towers.json` (or `$COLLAPSE_DATA`).

Scoring: the last survivor gets +3, and a launcher gets +1 per knockout. A match is first to 6, 10 or 15 points, or endless.

## Controls
| | Keyboard | Gamepad |
|---|---|---|
| Tower | WASD move, left click shove, E/Q or middle click kick, right click or Space jump, X use item, mouse to look (F also shoves) | Left stick, A jump, X shove, B kick, Y use item, right stick look |
| Ramp | Point at the tower and left click to fire (hold to boost the car), right click or C catapult, G fling yourself; or A/D aim and steer, hold Space to charge, W boost | Left stick, hold A, RT boost, LB catapult, RB fling yourself |
| Two players, P2 | Mouse as above, or arrows aim, hold Enter, Up boost | Second gamepad |
| Anywhere | Esc pause (online: menu), R restart round (not online), F11 fullscreen | Start pause |

Settings (saved between sessions): volume, graphics quality, bot difficulty, number of bots, round length, match target and an FPS counter.

## Install on Ubuntu
From [Releases](https://github.com/zacadieux/the-collapse/releases):

    sudo apt install ./the-collapse-1.7.1-amd64.deb

or, without installing anything:

    chmod +x the-collapse-1.7.1-x86_64.AppImage && ./the-collapse-1.7.1-x86_64.AppImage

## Windows
From Releases: unzip `the-collapse-1.7.1-windows.zip` and run `the-collapse.exe`. The file isn't signed, so Windows SmartScreen may ask you to confirm the first time (More info, then Run anyway).

If the AppImage complains about FUSE, install `libfuse2t64` (24.04) or `libfuse2` (22.04). The .deb ships an AppArmor profile, so Chromium's sandbox works on Ubuntu 24.04.

## Layout
- `src/`: the game code, in parts by area: `00-core` (settings, renderer, textures), `01-world` (physics, island, ramp, catapult), `02-tower` (pieces and the 16 towers), `03-players`, `04-projectiles`, `05-sea`, `06-input`, `07-state` (matches, rounds, power-ups), `08-survivors`, `09-launchers`, `10-hud`, `11-events-items`, `12-customise`, `13-tutorial`, `14-online`, `15-progress` (star bank, unlocks, match awards), `16-editor` (tower editor and gallery), `17-modes` (rules), `18-replay`, `99-main` (main loop). `node build.mjs` joins them in name order into `app/game.js`, one module, so every part can use what the others declare. Edit `src/`, not `app/game.js`.
- `app/`: what ships: `index.html` (the screens), `style.css`, the built `game.js`, the bundled libraries and fonts. Open it through any static web server to play in a browser.
- `main.js`, `preload.js`: the Electron wrapper. It serves `app/` over a private `game://` scheme, remembers the window size and fullscreen state, lets the menu's Quit button close the app, and runs online play (it starts the relay when you host and holds the game connection).
- `relay.js`: the online relay. Players connect to it over WebSocket; it passes messages between the host and everyone who joined.
- `update/`: the launcher feed (`latest.json` plus a zip of `app/`).

## Develop
    npm install
    node build.mjs            # after editing src/ (dist and publish-update.sh do this too)
    npm start                 # run the desktop app
    npx http-server app       # or play in a browser

## Release
1. Bump `version` in `package.json`.
2. Build the Linux packages with `npm run dist`. They land in `dist/`; attach the .deb, AppImage and tar.gz to a GitHub release. The .deb is over GitHub's 100 MB file limit, so don't commit it. Build the Windows zip with `npm run dist:win` and attach it too.
3. Run `./publish-update.sh "What changed"`, then commit and push so the launcher picks up the new version.

Partway through each round something happens to the tower: an earthquake, a wind gust that pushes everyone sideways, a rockfall from the sky, or the top crumbling away. Items also appear on the tower top: a shield (7 s where shoves, kicks and hits barely move you), a grappling hook (X or gamepad Y pulls you up to the highest point nearby) and a glider (hold jump while falling to glide back). Bots grab them too. Both can be turned off in Settings.

Customise (main menu) sets your name, colour and hat, for local games and online. Every round you play banks ★ 1 plus any stars you win that round; spend the bank in Customise on locked colours (Snow, Midnight, Cocoa, Gold) and hats (top hat, chef hat, viking helmet, wizard hat, halo). The results screen shows match awards: most knockouts, push-offs, shoves and kicks landed, items grabbed, the longest fall and the longest time on the tower.

Rules (Settings): *Classic* (last one standing), *King of the hill* (a glowing ring sits on the tower top and moves every 15 s; the most seconds in it wins when the time runs out; anyone knocked off is catapulted back in after 5 s) *Floor is lava* (lava fills the island after a few seconds and keeps rising) or *Mixed* (a different one each round). They work in every mode and online, where the host's rules apply.

When a round ends on a knockout, the last few seconds play again in slow motion around the player who fell. Enter, Space, a click or gamepad A skips it; Settings can turn replays off.

Tower editor (main menu) builds your own tower from the same pieces as the built-in ones: blocks, 3-tall pillars, half-height planks and 3-long bridges, in stone, wood (light) or steel (heavy). Pieces drop onto whatever is under them. Save it, press Play it to try it, or pick it under Tower in Settings. Online, the host's tower is sent to everyone. *Copy share code* gives a line of text (`CT1.…`) anyone can paste into *Load a code*; *Share online* puts your tower in the online gallery and *Gallery* lists the latest ones. Gallery towers also appear under Tower in Settings (Online gallery), most played first; each match played on one counts as a play. The editor and Customise work with a gamepad too (Controls in the editor lists the buttons). Tutorial walks through moving, jumping, shoving, kicking, items, dodging, the ramp, the catapult and flinging yourself.

A kick is slower than a shove but sends people flying, and it boots loose blocks (parapets, battlements) off the tower.

The catapult stands on a platform behind the launch deck, at the back centre of the attackers' side. Any launcher can use it when it's loaded (one catapult shared by everyone, about 6 s to reload). Right click (or C, or LB) lobs your dealt object high over the ramp so it drops onto the top of the tower where you point. G (or RB) flings you yourself onto the tower: you play out the rest of the round as a survivor, and if you're the last one standing, the win is yours. You're back on the ramp next round. Bots use it too. In two-player mode, P2 has the catapult (right click or Down) but can't fling themselves.

Once a shot leaves the jump it flies on its own. Where it crosses the lip decides where it goes, so aim and steer while it's still on the ramp.

Controls: on the tower, left click shoves, right click jumps and the mouse turns the camera (WASD to move). On the ramp, point at the tower: a ring and a dotted arc show where the shot will land, and left click fires. You don't pick what you throw. The ramp deals each launcher a random object and shows the next one. Keyboard and gamepad still work.
