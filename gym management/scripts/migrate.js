const dotenv = require('dotenv');
dotenv.config();

const pool = require('../src/config/db');
const ensureSchema = require('../src/config/ensureSchema');

ensureSchema()
  .then(() => console.log('Migration complete.'))
  .catch((err) => {
    console.error('Migration failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
