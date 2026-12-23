import type { StatsUserDetailDto, UserListEntryDto, UserListResponse } from '@contracts';

const MINUTE = 60_000;
export const ALICE = 'b1'.padEnd(32, '0');
export const BRUNO = 'b2'.padEnd(32, '0');
export const ANCIEN = 'b9'.padEnd(32, '0');

const user = (id: string, name: string, overrides: Partial<StatsUserDetailDto> = {}): StatsUserDetailDto => ({
  id, name, primaryImageTag: null, archived: false, isAdministrator: false, excludedFromStats: false, ...overrides,
});

const entry = (detail: StatsUserDetailDto, values: Omit<UserListEntryDto, 'user'>): UserListEntryDto => ({ user: detail, ...values });

/**
 * Liste de référence : Alice a le plus de temps (1re), Bruno le plus de visionnages (1er) ; l'ancien
 * compte, archivé, n'a rien regardé.
 */
export function userList(): UserListResponse {
  return {
    period: { from: '2026-10-26', to: '2026-11-24', since: null, timezone: 'Europe/Paris' },
    activeUserCount: 2,
    items: [
      entry(user(ALICE, 'Alice', { isAdministrator: true }), {
        watchCount: 3, totalPlayMs: 261 * MINUTE, completedCount: 2, itemCount: 3, lastWatchedAt: '2026-11-22T00:20:00.000Z', rank: { duration: 1, plays: 2 },
      }),
      entry(user(BRUNO, 'Bruno'), {
        watchCount: 5, totalPlayMs: 75 * MINUTE, completedCount: 1, itemCount: 4, lastWatchedAt: '2026-11-23T00:40:00.000Z', rank: { duration: 2, plays: 1 },
      }),
      entry(user(ANCIEN, 'Ancien compte', { archived: true }), {
        watchCount: 0, totalPlayMs: 0, completedCount: 0, itemCount: 0, lastWatchedAt: null, rank: { duration: null, plays: null },
      }),
    ],
  };
}
