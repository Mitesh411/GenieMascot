'use strict';

const pkg = require('./package.json');
const { resolveElectronBuilderConfig } = require('./scripts/signing-config.cjs');

module.exports = resolveElectronBuilderConfig(pkg.build, process.env);
