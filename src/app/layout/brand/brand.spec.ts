import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { axeViolations, provideTestOptimus } from '../../../testing/test-helpers';
import { BRAND_FALL_MS, Brand } from './brand';

describe('Brand', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([]), ...provideTestOptimus()] }));
  afterEach(() => vi.restoreAllMocks());

  function render() {
    const fixture = TestBed.createComponent(Brand);
    fixture.detectChanges();
    return { brand: fixture.componentInstance, element: fixture.nativeElement as HTMLElement };
  }

  /** Doublure de `Element.animate` (absent de jsdom) : chaque animation se termine aussitôt. */
  function stubAnimate() {
    const calls: { element: Element; keyframes: Keyframe[]; options: KeyframeAnimationOptions }[] = [];
    const animate = vi.fn(function (this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      calls.push({ element: this, keyframes, options });
      return { finished: Promise.resolve(), cancel: vi.fn() } as unknown as Animation;
    });
    Object.defineProperty(Element.prototype, 'animate', { value: animate, configurable: true, writable: true });
    Object.defineProperty(Element.prototype, 'getAnimations', { value: () => [], configurable: true, writable: true });
    return calls;
  }

  afterEach(() => {
    delete (Element.prototype as Partial<Element>).animate;
    delete (Element.prototype as Partial<Element>).getAnimations;
  });

  it('fait du logo et du nom un seul lien vers le tableau de bord', async () => {
    const { element } = render();
    const links = element.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('/tableau-de-bord');
    expect(links[0].getAttribute('aria-label')).toBe('Jellyfin Stat, tableau de bord');
    expect(links[0].querySelector('app-logo')).not.toBeNull();
    expect(links[0].querySelector('.brand__name')?.textContent?.trim()).toBe('Jellyfin Stat');
    expect(await axeViolations(element)).toEqual([]);
  });

  it('ne fait rien sans animations (jsdom)', async () => {
    const { brand } = render();
    await expect(brand.hide()).resolves.toBeUndefined();
    await expect(brand.reveal(480)).resolves.toBeUndefined();
  });

  it('efface la courbe, fait retomber ses barres de droite à gauche, puis les fait monter et retrace la courbe', async () => {
    const calls = stubAnimate();
    const { brand } = render();
    const has = (name: string) => (call: (typeof calls)[number]) => (call.element as Element).classList.contains(name);
    const isBar = has('logo__bar');

    await brand.hide();
    const falls = calls.filter(isBar);
    expect(falls.map((call) => call.options.delay)).toEqual([320, 275, 230, 185, 140]);
    // La courbe et sa découpe s'effacent, les points et leur découpe rétrécissent, dès le début.
    const curves = calls.filter(has('logo__curve'));
    expect(curves).toHaveLength(2);
    expect(curves[0].keyframes.at(-1)).toEqual({ strokeDashoffset: 1.1 });
    const points = calls.filter(has('logo__point'));
    expect(points).toHaveLength(10);
    expect(points.every((call) => (call.options.delay ?? 0) === 0 && call.options.fill === 'forwards')).toBe(true);
    // Les découpes du masque s'effacent par leur opacité (Firefox ne suit pas une transformation dans un masque).
    const cuts = calls.filter(has('logo__point--cut'));
    expect(cuts).toHaveLength(5);
    expect(cuts[0].keyframes.at(-1)).toEqual({ fillOpacity: 0 });
    expect(falls[0].options).toMatchObject({ duration: BRAND_FALL_MS, fill: 'forwards' });
    expect(falls[0].keyframes.at(-1)).toEqual({ transform: 'scaleY(0)' });
    expect(calls.filter((call) => (call.element as Element).classList.contains('logo__reflection'))).toHaveLength(5);
    expect(calls.find((call) => (call.element as Element).classList.contains('brand__name'))?.keyframes.at(-1)).toEqual({ opacity: 0 });

    calls.length = 0;
    await brand.reveal(480);
    const bars = calls.filter(isBar);
    expect(bars.map((call) => call.options.delay)).toEqual([480, 545, 610, 675, 740]);
    expect(bars[0].keyframes[0]).toEqual({ transform: 'scaleY(0)' });
    expect(calls.filter((call) => (call.element as Element).classList.contains('logo__reflection'))).toHaveLength(5);
    const name = calls.find((call) => (call.element as Element).classList.contains('brand__name'));
    expect(name?.options).toMatchObject({ delay: 570, fill: 'backwards' });
    // Puis la courbe se trace à partir de 900 ms, et les points apparaissent un à un sur son passage.
    expect(calls.filter(has('logo__curve')).map((call) => call.options.delay)).toEqual([900, 900]);
    const shown = calls.filter((call) => has('logo__point')(call) && !(call.element as Element).classList.contains('logo__point--cut'));
    expect(shown.map((call) => call.options.delay)).toEqual([900, 1025, 1150, 1275, 1400]);
    expect(shown[0].keyframes[0]).toEqual({ transform: 'scale(0)' });
    const cuts2 = calls.filter(has('logo__point--cut'));
    expect(cuts2.map((call) => call.options.delay)).toEqual([900, 1025, 1150, 1275, 1400]);
    expect(cuts2[0].keyframes[0]).toEqual({ fillOpacity: 0 });
  });
});
