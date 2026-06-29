const { makeTracker } = require('./testUtils');

function buildProvider(getFollowingImpl) {
  return {
    resolveUser: jest.fn(async (username) => ({
      id: username.toLowerCase(),
      username: username.toLowerCase(),
      displayName: username,
      profileUrl: `https://x.com/${username.toLowerCase()}`
    })),
    getFollowing: jest.fn(getFollowingImpl)
  };
}

describe('tracker flow', () => {
  test('adding a tracked user creates baseline without sending alerts', async () => {
    const provider = buildProvider(async () => [
      {
        id: 'old-1',
        username: 'existing',
        displayName: 'Existing',
        bio: 'bio',
        website: '',
        followersCount: 10,
        profileUrl: 'https://x.com/existing'
      }
    ]);
    const sendTelegramMessage = jest.fn().mockResolvedValue(undefined);
    const { db, tracker } = makeTracker({ provider, sendTelegramMessage });

    const result = await tracker.addTrackedUser('elonmusk');

    expect(result.baselineCount).toBe(1);
    expect(sendTelegramMessage).not.toHaveBeenCalled();
    expect(db.getPendingFollowEvents()).toHaveLength(0);

    db.close();
  });

  test('new following creates exactly one normal alert', async () => {
    const provider = buildProvider();
    provider.getFollowing
      .mockResolvedValueOnce([
        {
          id: 'old-1',
          username: 'existing',
          displayName: 'Existing',
          bio: 'bio',
          website: '',
          followersCount: 10,
          profileUrl: 'https://x.com/existing'
        }
      ])
      .mockResolvedValueOnce([
        {
          id: 'old-1',
          username: 'existing',
          displayName: 'Existing',
          bio: 'bio',
          website: '',
          followersCount: 10,
          profileUrl: 'https://x.com/existing'
        },
        {
          id: 'new-1',
          username: 'newaccount',
          displayName: 'New Account',
          bio: 'new bio',
          website: 'https://example.com',
          followersCount: 1234,
          profileUrl: 'https://x.com/newaccount'
        }
      ]);

    const sendTelegramMessage = jest.fn().mockResolvedValue(undefined);
    const { db, tracker } = makeTracker({ provider, sendTelegramMessage });

    await tracker.addTrackedUser('elonmusk');
    const result = await tracker.runScan('manual');

    expect(result.newEvents).toBe(1);
    expect(sendTelegramMessage).toHaveBeenCalledTimes(1);
    expect(sendTelegramMessage.mock.calls[0][0]).toContain('🆕 New Follow Detected');
    expect(sendTelegramMessage.mock.calls[0][0]).toContain('@newaccount');
    expect(sendTelegramMessage.mock.calls[0][0]).toContain('Name: New Account');

    db.close();
  });

  test('same following detected again does not duplicate alert', async () => {
    const provider = buildProvider();
    provider.getFollowing
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'new-1',
          username: 'newaccount',
          displayName: 'New Account',
          bio: 'new bio',
          website: 'https://example.com',
          followersCount: 1234,
          profileUrl: 'https://x.com/newaccount'
        }
      ])
      .mockResolvedValueOnce([
        {
          id: 'new-1',
          username: 'newaccount',
          displayName: 'New Account',
          bio: 'new bio',
          website: 'https://example.com',
          followersCount: 1234,
          profileUrl: 'https://x.com/newaccount'
        }
      ]);

    const sendTelegramMessage = jest.fn().mockResolvedValue(undefined);
    const { db, tracker } = makeTracker({ provider, sendTelegramMessage });

    await tracker.addTrackedUser('elonmusk');
    await tracker.runScan('manual');
    await tracker.runScan('manual');

    expect(sendTelegramMessage).toHaveBeenCalledTimes(1);

    db.close();
  });

  test('removing a user makes user inactive', async () => {
    const provider = buildProvider(async () => []);
    const { db, tracker } = makeTracker({ provider });

    await tracker.addTrackedUser('elonmusk');
    tracker.removeTrackedUser('elonmusk');

    expect(db.getTrackedUserByUsername('elonmusk').active).toBe(0);

    db.close();
  });
});
