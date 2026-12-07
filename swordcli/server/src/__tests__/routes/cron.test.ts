import { describe, expect, it } from 'vitest';
import { matchesCron } from '../../routes/cron.js';

describe('local cron matching', () => {
  it('matches a weekday schedule in the selected IANA timezone', () => {
    expect(matchesCron('0 9 * * 1-5', new Date('2026-12-07T03:00:00.000Z'), 'Asia/Dhaka')).toBe(true);
    expect(matchesCron('0 9 * * 1-5', new Date('2026-12-06T03:00:00.000Z'), 'Asia/Dhaka')).toBe(false);
  });

  it('supports minute steps and wildcard schedules', () => {
    expect(matchesCron('*/15 * * * *', new Date('2026-12-07T03:15:00.000Z'), 'Asia/Dhaka')).toBe(true);
    expect(matchesCron('0 0 * * *', new Date('2026-12-07T18:00:00.000Z'), 'Asia/Dhaka')).toBe(true);
  });

  it('rejects malformed expressions and invalid steps', () => {
    expect(() => matchesCron('* * * *', new Date(), 'UTC')).toThrow(/five-field/i);
    expect(() => matchesCron('1,,2 * * * *', new Date(), 'UTC')).toThrow(/empty/i);
    expect(() => matchesCron('*/0 * * * *', new Date(), 'UTC')).toThrow(/positive/i);
  });
});
