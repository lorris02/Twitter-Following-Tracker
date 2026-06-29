const { makeTracker } = require('./testUtils');

function buildProvider() {
  return {
    resolveUser: jest.fn(async (username) => ({
      id: username.toLowerCase(),
      username: username.toLowerCase(),
      displayName: username,
      profileUrl: `https://x.com/${username.toLowerCase()}`
    })),
    getFollowing: jest.fn()
  };
}

describe('hot alert flow', () => {
  test('three tracked users following same account creates HOT alert', async () => {
    const provider = buildProvider();
    const commonAccount = {
      id: 'shared-1',
      username: 'sharedaccount',
      displayName: 'Shared Account',
      bio: 'shared bio',
      website: 'https://shared.example',
      followersCount: 9999,
      profileUrl: 'https://x.com/sharedaccount'
    };

    let callCount = 0;
    provider.getFollowing.mockImplementation(async () => {
      callCount += 1;
      if (callCount === 3) {
        return [];
      }
      return [commonAccount];
    });

    const sendTelegramMessage = jest.fn().mockResolvedValue(undefined);
    const { db, tracker } = makeTracker({
      provider,
      sendTelegramMessage,
      config: { hotThresholdMin: 3, hotThresholdMax: 5 }
    });

    await tracker.addTrackedUser('usera');
    await tracker.addTrackedUser('userb');
    await tracker.addTrackedUser('userc');
    await tracker.runScan('manual');

    expect(sendTelegramMessage).toHaveBeenCalledTimes(2);
    expect(sendTelegramMessage.mock.calls[1][0]).toContain('🔥 HOT FOLLOW DETECTED');
    expect(sendTelegramMessage.mock.calls[1][0]).toContain('@sharedaccount');
    expect(sendTelegramMessage.mock.calls[1][0]).toContain('@usera');
    expect(sendTelegramMessage.mock.calls[1][0]).toContain('@userb');
    expect(sendTelegramMessage.mock.calls[1][0]).toContain('@userc');

    db.close();
  });

  test('HOT alert does not duplicate for same threshold', async () => {
    const provider = buildProvider();
    const commonAccount = {
      id: 'shared-1',
      username: 'sharedaccount',
      displayName: 'Shared Account',
      bio: 'shared bio',
      website: 'https://shared.example',
      followersCount: 9999,
      profileUrl: 'https://x.com/sharedaccount'
    };

    let callCount = 0;
    provider.getFollowing.mockImplementation(async () => {
      callCount += 1;
      if (callCount === 3) {
        return [];
      }
      return [commonAccount];
    });

    const sendTelegramMessage = jest.fn().mockResolvedValue(undefined);
    const { db, tracker } = makeTracker({
      provider,
      sendTelegramMessage,
      config: { hotThresholdMin: 3, hotThresholdMax: 5 }
    });

    await tracker.addTrackedUser('usera');
    await tracker.addTrackedUser('userb');
    await tracker.addTrackedUser('userc');
    await tracker.runScan('manual');
    await tracker.runScan('manual');

    const hotMessages = sendTelegramMessage.mock.calls.filter((call) => call[0].includes('HOT FOLLOW DETECTED'));
    expect(hotMessages).toHaveLength(1);

    db.close();
  });
});
