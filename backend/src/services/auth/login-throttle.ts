/**
 * Limitation des échecs de connexion, en mémoire (un seul processus Node en production).
 * Fenêtre glissante : par adresse IP et, en complément, globale (essais répartis sur plusieurs IP).
 */

export interface LoginThrottleOptions {
  windowMs: number;
  maxFailuresPerIp: number;
  maxFailuresGlobal: number;
}

export const DEFAULT_LOGIN_THROTTLE: Readonly<LoginThrottleOptions> = {
  windowMs: 15 * 60_000,
  maxFailuresPerIp: 5,
  maxFailuresGlobal: 50,
};

export type ThrottleDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export class LoginThrottle {
  private readonly failuresByIp = new Map<string, number[]>();
  private globalFailures: number[] = [];

  constructor(
    private readonly options: LoginThrottleOptions = DEFAULT_LOGIN_THROTTLE,
    private readonly now: () => number = Date.now,
  ) {}

  check(ip: string): ThrottleDecision {
    const now = this.now();
    const ipFailures = this.prune(this.failuresByIp.get(ip) ?? [], now);
    this.globalFailures = this.prune(this.globalFailures, now);

    const blockers: number[] = [];
    if (ipFailures.length >= this.options.maxFailuresPerIp) blockers.push(ipFailures[0] ?? now);
    if (this.globalFailures.length >= this.options.maxFailuresGlobal) blockers.push(this.globalFailures[0] ?? now);
    if (blockers.length === 0) return { allowed: true };

    const unblockAt = Math.max(...blockers) + this.options.windowMs;
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((unblockAt - now) / 1000)) };
  }

  recordFailure(ip: string): void {
    const now = this.now();
    this.failuresByIp.set(ip, [...this.prune(this.failuresByIp.get(ip) ?? [], now), now]);
    this.globalFailures = [...this.prune(this.globalFailures, now), now];
  }

  recordSuccess(ip: string): void {
    this.failuresByIp.delete(ip);
  }

  private prune(timestamps: number[], now: number): number[] {
    return timestamps.filter((t) => now - t < this.options.windowMs);
  }
}
