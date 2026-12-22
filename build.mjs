// Joins src/*.js (in file-name order) into app/game.js, the one module the page loads.
// The parts share one scope, exactly as if they were one file, so any part can use anything
// declared in another. Run after editing src/: node build.mjs  (npm run dist and publish-update.sh run it too)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const dir = new URL('./src/', import.meta.url), files = readdirSync(dir).filter(f => f.endsWith('.js')).sort();
const out = files.map(f => readFileSync(new URL(f, dir), 'utf8')).join('');
writeFileSync(new URL('./app/game.js', import.meta.url), `// Built from src/ by build.mjs. Edit the files in src/, not this one.\n${out}`);
console.log(`app/game.js from ${files.length} parts, ${out.split('\n').length - 1} lines`);
