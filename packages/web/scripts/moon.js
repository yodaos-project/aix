const fs = require('node:fs');
const path = require('node:path');

// A checkout may have a local SDK under the ignored target directory.
const local = path.resolve(__dirname, '../../../target/moonbit/sdk');
const home = process.env.MOON_HOME || (fs.existsSync(path.join(local, 'bin/moon')) ? local : undefined);
module.exports = (name) => (home ? path.join(home, 'bin', name) : name);
