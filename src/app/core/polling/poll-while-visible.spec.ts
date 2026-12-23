import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { pollWhileVisible } from './poll-while-visible';

const action = vi.fn();

@Component({ template: '' })
class Host {
  readonly polling = pollWhileVisible(action, 3000);
}

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('pollWhileVisible', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    action.mockClear();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });

  it('rafraîchit toutes les 3 s tant que l’onglet est visible', () => {
    const fixture = TestBed.createComponent(Host);
    expect(fixture.componentInstance.polling.running()).toBe(true);
    vi.advanceTimersByTime(2999);
    expect(action).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(action).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(6000);
    expect(action).toHaveBeenCalledTimes(3);
  });

  it('s’arrête quand l’onglet est masqué, puis reprend aussitôt au retour', () => {
    const fixture = TestBed.createComponent(Host);
    setVisibility('hidden');
    expect(fixture.componentInstance.polling.running()).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(action).not.toHaveBeenCalled();

    setVisibility('visible');
    expect(action).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.polling.running()).toBe(true);
    vi.advanceTimersByTime(3000);
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('ne démarre pas dans un onglet déjà masqué', () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    const fixture = TestBed.createComponent(Host);
    expect(fixture.componentInstance.polling.running()).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(action).not.toHaveBeenCalled();
  });

  it('s’arrête définitivement à la destruction du composant', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.destroy();
    vi.advanceTimersByTime(10_000);
    setVisibility('visible');
    expect(action).not.toHaveBeenCalled();
  });
});
