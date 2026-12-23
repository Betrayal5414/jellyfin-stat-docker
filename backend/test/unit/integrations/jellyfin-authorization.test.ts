import { describe, expect, it } from 'vitest';
import {
  buildAuthorizationHeader,
  jellyfinUrl,
  normalizeJellyfinId,
} from '../../../src/integrations/jellyfin/authorization.js';

const identity = { client: 'Jellyfin Stat', device: 'backend', deviceId: 'id-1', version: '0.1.0' };

describe('autorisation Jellyfin', () => {
  it("construit l'en-tête MediaBrowser avec des valeurs encodées", () => {
    expect(buildAuthorizationHeader(identity)).toBe(
      'MediaBrowser Client="Jellyfin%20Stat", Device="backend", DeviceId="id-1", Version="0.1.0"',
    );
    expect(buildAuthorizationHeader(identity, 'a"b')).toMatch(/, Token="a%22b"$/);
  });

  it("assemble l'URL du serveur avec ou sans sous-chemin et barre oblique finale", () => {
    expect(jellyfinUrl('http://127.0.0.1:8096/jellyfin/', '/Users/AuthenticateByName')).toBe(
      'http://127.0.0.1:8096/jellyfin/Users/AuthenticateByName',
    );
    expect(jellyfinUrl('https://exemple.test', 'Sessions')).toBe('https://exemple.test/Sessions');
  });

  it('normalise les identifiants (sans tirets, en minuscules)', () => {
    expect(normalizeJellyfinId('AAAAAAAA-BBBB-CCCC-DDDD-000000000001')).toBe('aaaaaaaabbbbccccdddd000000000001');
  });
});
