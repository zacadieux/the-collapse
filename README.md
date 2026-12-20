# The Collapse

A local party game. Launchers send boulders, wrecking balls, logs, barrel bombs, scatter rocks, crate stacks and ram cars down a ramp and off a jump into a block tower. Everyone standing on top tries to keep their footing. The last one standing wins the round, and if the timer runs out first, whoever is highest up wins.

Each round picks one of thirteen towers: The Block, Ziggurat, Castle, Staircase, Ruins, Arcade (two storeys of arches), Stilts (a house on a platform held up by legs), Twin Towers (joined by a bridge) Pagoda (tiers of colonnades and decks), Skyscraper (five open floors), Aqueduct (three tiers of arches), Keep (turrets round a tall central keep) and Lighthouse (a striped tower on a round podium with a lit lantern room). Each has its own colour scheme, with lit windows, band courses, corner stones and pennants that fall with their blocks. They're built from cubes, pillars, beams and deck planks in sandstone, light wood that's easy to knock loose, and heavy steel. You can lock a tower in Settings.

The tower stands on its own cliff-sided island, across a channel from the ramp and the crowd on the mainland. Towers are tall, up to about 16 m. Most sit on steel legs with a top that's wider than the legs, so there's room to spread out at the start. Anything knocked off the tower drops into the ocean, floats for a while, gets carried out to sea by the current and sinks.

The round's winner earns stars (3 for the last one standing, 2 for the launcher with the most knockouts). Spend them on the results screen on power-ups for the next round: Heavy boots, Spring legs, Quick feet and Second wind on the tower; Heavy load, Fast reload and Big shot on the ramp. Bots shop too. The match leader wears a crown.

Part of **Cadieux Creations**. Install and update it from the launcher ([zacadieux/Game-Launcher](https://github.com/zacadieux/Game-Launcher)), or grab a Linux build from [Releases](https://github.com/zacadieux/the-collapse/releases).

Built with Three.js 0.160 and cannon-es 0.20. The desktop app is Electron.

## Modes
- **Hold the tower:** you're on top with a crowd of bots while two bot launchers come for you.
- **Run the ramp:** you launch against a bot rival and score a point for every knockout.
- **Two players:** split screen on one keyboard, or two gamepads. P1 holds the tower and P2 runs the ramp.

Scoring: the last survivor gets +3, and a launcher gets +1 per knockout. A match is first to 6, 10 or 15 points, or endless.

## Controls
| | Keyboard | Gamepad |
|---|---|---|
| Tower | WASD move, Space jump, F shove, drag to look | Left stick, A jump, X shove, right stick look |
| Ramp | A/D aim and steer, hold Space to charge, 1/2/3 pick object, W boost the car | Left stick, hold A, LB/RB pick, RT boost |
| Two players, P2 | Arrows aim, hold Enter, Down switch, Up boost | Second gamepad |
| Anywhere | Esc pause, R restart round, F11 fullscreen | Start pause |

Settings (saved between sessions): volume, graphics quality, bot difficulty, number of bots, round length, match target and an FPS counter.

## Install on Ubuntu
From [Releases](https://github.com/zacadieux/the-collapse/releases):

    sudo apt install ./the-collapse-0.9.0-amd64.deb

or, without installing anything:

    chmod +x the-collapse-0.9.0-x86_64.AppImage && ./the-collapse-0.9.0-x86_64.AppImage

If the AppImage complains about FUSE, install `libfuse2t64` (24.04) or `libfuse2` (22.04). The .deb ships an AppArmor profile, so Chromium's sandbox works on Ubuntu 24.04.

## Layout
- `app/`: the game itself (`index.html` plus the bundled libraries and fonts). Open it through any static web server to play in a browser.
- `main.js`, `preload.js`: the Electron wrapper. It serves `app/` over a private `game://` scheme, remembers the window size and fullscreen state, and lets the menu's Quit button close the app.
- `update/`: the launcher feed (`latest.json` plus a zip of `app/`).

## Develop
    npm install
    npm start                 # run the desktop app
    npx http-server app       # or play in a browser

## Release
1. Bump `version` in `package.json`.
2. Build the Linux packages with `npm run dist`. They land in `dist/`; attach the .deb, AppImage and tar.gz to a GitHub release. The .deb is over GitHub's 100 MB file limit, so don't commit it.
3. Run `./publish-update.sh "What changed"`, then commit and push so the launcher picks up the new version.

Once a shot leaves the jump it flies on its own. Where it crosses the lip decides where it goes, so aim and steer while it's still on the ramp.

Controls: on the tower, left click shoves, right click jumps and the mouse turns the camera (WASD to move). On the ramp, point at the tower: a ring and a dotted arc show where the shot will land, and left click fires. You don't pick what you throw. The ramp deals each launcher a random object and shows the next one. Keyboard and gamepad still work.
