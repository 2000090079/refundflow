const { loadConfig } = require('../src/config');

const valid = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  ORCHESTRATOR_API_KEY: 'o'.repeat(32),
  ASSISTANT_API_KEY: 'a'.repeat(32),
  SESSION_SECRET: 's'.repeat(32),
};

describe('configuration', () => {
  test('accepts valid values', () => {
    expect(loadConfig(valid)).toMatchObject({ PORT: 3000, TRUST_PROXY: 0 });
  });

  test.each([
    ['DATABASE_URL', 'f'.repeat(64), 'must start with postgresql://'],
    ['DATABASE_URL', 'https://example.com', 'must start with postgresql://'],
    ['SESSION_SECRET', 'short-value', 'at least 32 characters'],
    ['SESSION_SECRET', 'a'.repeat(32), 'must all differ'],
  ])('a wrong %s is explained without showing the value', (name, value, reason) => {
    let message;
    try { loadConfig({ ...valid, [name]: value }); } catch (err) { message = err.message; }
    expect(message).toContain(reason);
    expect(message).not.toContain(value);
  });
});
