import { describe, expect, it } from 'vitest';
import { formatSetupCode, normalizeSetupCode } from '../../../src/services/auth/setup.service.js';

describe('code de configuration du premier lancement', () => {
  it('se présente par groupes de quatre', () => {
    expect(formatSetupCode('ABCDEFGHJKLM')).toBe('ABCD-EFGH-JKLM');
  });

  it('se saisit sans tenir compte de la casse, des espaces ni des tirets', () => {
    expect(normalizeSetupCode(' abcd-efgh jklm ')).toBe('ABCDEFGHJKLM');
    expect(normalizeSetupCode('ABCD - EFGH - JKLM')).toBe('ABCDEFGHJKLM');
  });
});
