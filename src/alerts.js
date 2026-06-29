function formatFollowersCount(value) {
  const number = Number(value || 0);
  return new Intl.NumberFormat('en-US').format(number);
}

function formatOptionalLine(label, value) {
  if (!value) {
    return '';
  }
  return `${label}: ${value}`;
}

function formatNormalFollowAlert({ trackedUser, account }) {
  const lines = [
    '🆕 New Follow Detected',
    '',
    `Tracked user: @${trackedUser.username}`,
    `Followed: @${account.username}`,
    `Name: ${account.displayName || ''}`.trim(),
    `Followers: ${formatFollowersCount(account.followersCount)}`,
    formatOptionalLine('Website', account.website),
    formatOptionalLine('Bio', account.bio),
    `Link: ${account.profileUrl || `https://x.com/${account.username}`}`
  ].filter(Boolean);

  return lines.join('\n');
}

function formatHotFollowAlert({ account, trackedUsers, thresholdCount }) {
  const lines = [
    '🔥 HOT FOLLOW DETECTED',
    '',
    `@${account.username} was followed by ${thresholdCount} tracked users:`,
    ...trackedUsers.map((username) => `- @${username}`),
    '',
    `Name: ${account.displayName || ''}`.trim(),
    `Followers: ${formatFollowersCount(account.followersCount)}`,
    formatOptionalLine('Website', account.website),
    formatOptionalLine('Bio', account.bio),
    `Link: ${account.profileUrl || `https://x.com/${account.username}`}`
  ].filter(Boolean);

  return lines.join('\n');
}

function formatHelpMessage() {
  return [
    'Commands:',
    '/start - show this help',
    '/help - show this help',
    '/add username - track a user and save current follows as baseline',
    '/remove username - mark a tracked user inactive',
    '/list - list active tracked users',
    '/check - run one scan immediately',
    '/status - show tracker status',
    '/provider - show active provider details'
  ].join('\n');
}

function formatStatusMessage({
  providerName,
  trackedUsersCount,
  lastScanAt,
  pollIntervalMinutes,
  hotThresholdMin,
  hotThresholdMax,
  maxPagesPerUser,
  databasePath
}) {
  return [
    'Status',
    `active provider: ${providerName}`,
    `tracked users count: ${trackedUsersCount}`,
    `last scan time: ${lastScanAt || 'never'}`,
    `poll interval: ${pollIntervalMinutes} minutes`,
    `hot threshold: ${hotThresholdMin}-${hotThresholdMax}`,
    `max pages per user: ${maxPagesPerUser}`,
    `database path: ${databasePath}`,
    'warning that SocialData cost depends on total followed users returned'
  ].join('\n');
}

function formatProviderMessage({ providerName, details }) {
  return [
    `Provider: ${providerName}`,
    details
  ].join('\n');
}

module.exports = {
  formatFollowersCount,
  formatNormalFollowAlert,
  formatHotFollowAlert,
  formatHelpMessage,
  formatStatusMessage,
  formatProviderMessage
};
