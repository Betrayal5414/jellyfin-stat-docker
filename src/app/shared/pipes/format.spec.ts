import { formatBitrate, formatDuration, formatOrdinal, formatPosition, formatRelativeTime, playMethodLabel, transcodeReasonLabel } from './format';
import { DurationPipe, RelativeTimePipe, TicksPipe } from './format.pipes';

describe('mises en forme', () => {
  it('formate les durées en secondes, minutes, heures et jours', () => {
    expect(formatDuration(0)).toBe('0 s');
    expect(formatDuration(45_900)).toBe('45 s');
    expect(formatDuration(60_000)).toBe('1 min');
    expect(formatDuration(59 * 60_000 + 59_000)).toBe('59 min');
    expect(formatDuration(3_600_000)).toBe('1 h 00');
    expect(formatDuration(65 * 60_000)).toBe('1 h 05');
    expect(formatDuration(24 * 3_600_000)).toBe('1 j');
    expect(formatDuration(108 * 3_600_000 + 30 * 60_000)).toBe('4 j 12 h');
  });

  it('gère les valeurs absentes ou invalides', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(undefined)).toBe('—');
    expect(formatDuration(-5)).toBe('0 s');
    expect(formatDuration(Number.NaN)).toBe('0 s');
    expect(formatPosition(null)).toBe('—');
    expect(formatPosition(-1)).toBe('—');
  });

  it('formate une position en ticks Jellyfin (1 ms = 10 000 ticks)', () => {
    expect(formatPosition(0)).toBe('0:00');
    expect(formatPosition(45 * 10_000_000)).toBe('0:45');
    expect(formatPosition((23 * 60 + 45) * 10_000_000)).toBe('23:45');
    expect(formatPosition((3600 + 23 * 60 + 45) * 10_000_000)).toBe('1:23:45');
  });

  it('formate les dates relatives en français', () => {
    const now = new Date('2026-11-23T12:00:00Z');
    expect(formatRelativeTime('2026-11-23T11:59:40Z', now)).toBe('à l’instant');
    expect(formatRelativeTime('2026-11-23T11:55:00Z', now)).toBe('il y a 5 minutes');
    expect(formatRelativeTime('2026-11-23T09:00:00Z', now)).toBe('il y a 3 heures');
    expect(formatRelativeTime('2026-11-22T12:00:00Z', now)).toBe('hier');
    expect(formatRelativeTime('2026-11-02T12:00:00Z', now)).toBe('il y a 3 semaines');
    expect(formatRelativeTime('2026-11-23T12:10:00Z', now)).toBe('dans 10 minutes');
    expect(formatRelativeTime('pas une date', now)).toBe('—');
    expect(formatRelativeTime(null, now)).toBe('—');
  });

  it('expose ces mises en forme en pipes', () => {
    expect(new DurationPipe().transform(65 * 60_000)).toBe('1 h 05');
    expect(new TicksPipe().transform(90 * 10_000_000)).toBe('1:30');
    expect(new TicksPipe().transform(65 * 60 * 10_000_000, 'duration')).toBe('1 h 05');
    expect(new RelativeTimePipe().transform('2026-11-23T11:55:00Z', new Date('2026-11-23T12:00:00Z'))).toBe('il y a 5 minutes');
  });

  it('nomme les méthodes de lecture, les débits et les raisons de transcodage', () => {
    expect(playMethodLabel('DirectPlay')).toBe('Directe');
    expect(playMethodLabel('Transcode')).toBe('Transcodage');
    expect(playMethodLabel(null)).toBe('—');
    expect(playMethodLabel('Autre')).toBe('Autre');
    expect(formatBitrate(3_619_539)).toBe('3,6 Mbit/s');
    expect(formatBitrate(640_000)).toBe('640 kbit/s');
    expect(formatBitrate(null)).toBe('—');
    expect(transcodeReasonLabel('AudioCodecNotSupported')).toBe('codec audio non pris en charge');
    expect(transcodeReasonLabel('RaisonFuture')).toBe('RaisonFuture');
  });

  it('écrit les rangs en abrégé', () => {
    expect([1, 2, 15].map(formatOrdinal)).toEqual(['1er', '2e', '15e']);
  });
});
