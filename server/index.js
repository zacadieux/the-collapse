// Entry point for hosting (Hostinger Node.js apps and similar): listens on $PORT.
const { start } = require('./relay.js');
const port = +process.env.PORT || 3000;
start(port, { log: m => console.log(new Date().toISOString(), m) }).on('listening', () => console.log(`The Collapse server on port ${port}`));
