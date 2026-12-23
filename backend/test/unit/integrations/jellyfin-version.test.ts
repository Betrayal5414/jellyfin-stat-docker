import { describe, expect, it } from 'vitest';
import { capabilitiesFor, parseVersion } from '../../../src/integrations/jellyfin/version.js';

describe('versions de Jellyfin', () => {
  it('lit les numéros de version', () => {
    expect(parseVersion('12.4.0')).toEqual([12, 4, 0]);
    expect(parseVersion('10.10')).toEqual([10, 10, 0]);
    expect(parseVersion('version inconnue')).toBeNull();
  });

  it('détermine les capacités selon la version', () => {
    expect(capabilitiesFor('12.4.0')).toEqual({ supported: true, sessionsWebSocket: true });
    expect(capabilitiesFor('10.11.11')).toEqual({ supported: true, sessionsWebSocket: true });
    expect(capabilitiesFor('10.10.7')).toEqual({ supported: true, sessionsWebSocket: false });
    expect(capabilitiesFor('10.9.11')).toEqual({ supported: false, sessionsWebSocket: false });
    expect(capabilitiesFor('')).toEqual({ supported: false, sessionsWebSocket: false });
  });
});
