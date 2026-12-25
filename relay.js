// The relay lives in server/relay.js (so server/ can be deployed on its own). Run it from here too: node relay.js [port]
module.exports = require('./server/relay.js');
if (require.main === module) { const port = +process.argv[2] || 7777; module.exports.start(port, { log: m => console.log(new Date().toISOString(), m) }).on('listening', () => console.log(`The Collapse relay listening on port ${port}`)); }
