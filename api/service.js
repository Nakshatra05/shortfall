'use strict';
const { privateStore } = require('../lib/store');
const { createService } = require('../lib/service');

// The hosted entry point has no filesystem fallback.
module.exports = createService(privateStore());
