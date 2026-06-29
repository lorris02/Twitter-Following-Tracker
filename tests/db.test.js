const { createDatabase } = require('../src/db');

describe('database', () => {
  test('persists tracked users and inactive state', () => {
    const db = createDatabase(':memory:');
    const tracked = db.saveTrackedUser({
      id: '123',
      username: 'elonmusk',
      displayName: 'Elon Musk',
      profileUrl: 'https://x.com/elonmusk'
    });

    expect(tracked.username).toBe('elonmusk');
    expect(db.countActiveTrackedUsers()).toBe(1);

    db.markTrackedUserInactive('elonmusk');
    expect(db.getTrackedUserByUsername('elonmusk').active).toBe(0);

    db.close();
  });
});
