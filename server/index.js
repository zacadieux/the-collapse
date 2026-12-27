// Entry point for hosting (Hostinger Node.js apps and similar): listens on $PORT.
// The gallery is kept in the home folder by default, because each deploy runs from a fresh copy of the app folder.
const os = require('os'), path = require('path');
if (!process.env.COLLAPSE_DATA) process.env.COLLAPSE_DATA = path.join(os.homedir(), 'collapse-data');
const { start } = require('./relay.js');
const port = +process.env.PORT || 3000;
start(port, { log: m => console.log(new Date().toISOString(), m) }).on('listening', () => console.log(`The Collapse server on port ${port}, gallery in ${process.env.COLLAPSE_DATA}`));
