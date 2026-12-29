'use strict';

const path = require('node:path');

require('dotenv').config({ path: process.env.SAIGONTRADE_ENV_FILE || path.join(__dirname, '.env.local') });
