const fs = require('node:fs');
const path = require('node:path');
const { createSocialDataProvider } = require('../src/providers/socialDataProvider');

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const index = trimmed.indexOf('=');
    if (index === -1) {
      continue;
    }

    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

async function main() {
  loadDotEnv(path.join(process.cwd(), '.env'));

  const username = process.argv[2];
  if (!username) {
    console.error('Usage: npm run debug:socialdata -- <username>');
    process.exit(1);
  }

  const provider = createSocialDataProvider({
    apiKey: process.env.SOCIALDATA_API_KEY,
    baseUrl: process.env.SOCIALDATA_BASE_URL,
    maxPagesPerUser: 1,
    debug: true,
    logger: console
  });

  const profile = await provider.resolveUser(username);
  console.log('Normalized profile result:');
  console.log(JSON.stringify(profile, null, 2));

  const page = await provider.getFollowingPage(profile.id);
  console.log('Following page 1:');
  console.log(JSON.stringify({
    count: page.items.length,
    keys: Array.isArray(page.raw) ? ['<array>'] : Object.keys(page.raw || {})
  }, null, 2));
}

main().catch((error) => {
  console.error(error.message || String(error));
  process.exit(1);
});
