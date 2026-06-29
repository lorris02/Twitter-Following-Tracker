const { createManualProvider } = require('./manualProvider');
const { createSocialDataProvider } = require('./socialDataProvider');

function createProvider(options = {}) {
  const providerName = String(options.provider || process.env.PROVIDER || 'socialdata').toLowerCase();

  if (providerName === 'socialdata') {
    return createSocialDataProvider(options);
  }

  if (providerName === 'manual') {
    return createManualProvider(options);
  }

  throw new Error(`Unknown provider: ${providerName}`);
}

module.exports = {
  createProvider
};
