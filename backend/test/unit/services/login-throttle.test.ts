import { describe, expect, it } from 'vitest';
import { LoginThrottle } from '../../../src/services/auth/login-throttle.js';

function setup(maxFailuresPerIp = 3, maxFailuresGlobal = 10) {
  let now = 1_000_000;
  const throttle = new LoginThrottle({ windowMs: 60_000, maxFailuresPerIp, maxFailuresGlobal }, () => now);
  return { throttle, advance: (ms: number) => (now += ms) };
}

describe('LoginThrottle', () => {
  it('bloque une IP après le nombre maximal d échecs, avec un délai de reprise', () => {
    const { throttle, advance } = setup();
    for (let i = 0; i < 3; i += 1) {
      expect(throttle.check('1.1.1.1')).toEqual({ allowed: true });
      throttle.recordFailure('1.1.1.1');
      advance(1_000);
    }
    const decision = throttle.check('1.1.1.1');
    expect(decision).toEqual({ allowed: false, retryAfterSeconds: 57 });
    expect(throttle.check('2.2.2.2')).toEqual({ allowed: true });
  });

  it('débloque une fois la fenêtre écoulée', () => {
    const { throttle, advance } = setup();
    for (let i = 0; i < 3; i += 1) throttle.recordFailure('1.1.1.1');
    advance(60_000);
    expect(throttle.check('1.1.1.1')).toEqual({ allowed: true });
  });

  it('remet le compteur de l IP à zéro après une connexion réussie', () => {
    const { throttle } = setup();
    throttle.recordFailure('1.1.1.1');
    throttle.recordFailure('1.1.1.1');
    throttle.recordSuccess('1.1.1.1');
    throttle.recordFailure('1.1.1.1');
    expect(throttle.check('1.1.1.1')).toEqual({ allowed: true });
  });

  it('applique aussi une limite globale (essais répartis sur plusieurs IP)', () => {
    const { throttle } = setup(100, 5);
    for (let i = 0; i < 5; i += 1) throttle.recordFailure(`10.0.0.${i}`);
    expect(throttle.check('10.0.0.99').allowed).toBe(false);
  });
});
