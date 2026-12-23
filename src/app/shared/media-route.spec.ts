import { formatBytes, episodeCode } from './pipes/format';
import { mediaRoute } from './media-route';

describe('liens vers les fiches et mises en forme du catalogue', () => {
  it('mène un film, une série ou un épisode à sa fiche, une saison à sa série', () => {
    expect(mediaRoute({ id: 'm', type: 'Movie', seriesId: null })).toEqual(['/films', 'm']);
    expect(mediaRoute({ id: 's', type: 'Series', seriesId: null })).toEqual(['/series', 's']);
    expect(mediaRoute({ id: 'e', type: 'Episode', seriesId: 's' })).toEqual(['/series', 's', 'episodes', 'e']);
    expect(mediaRoute({ id: 'e', type: 'Episode', seriesId: 's' }, { episodeToSeries: true })).toEqual(['/series', 's']);
    expect(mediaRoute({ id: 'e', type: 'Episode', seriesId: null })).toBeNull();
    expect(mediaRoute({ id: 'x', type: 'Other', seriesId: null })).toBeNull();
  });

  it('écrit les tailles en unités décimales et les numéros d’épisode', () => {
    expect([0, 999, 2_503_088_858, 4_717_000_000_000].map(formatBytes)).toEqual(['0 octets', '999 octets', '2,5 Go', '4,7 To']);
    expect(formatBytes(null)).toBe('—');
    expect(episodeCode(1, 2)).toBe('S1 · É2');
    expect(episodeCode(null, 2)).toBe('');
  });
});
