import { TestBed } from '@angular/core/testing';
import { LOGO_BARS, LOGO_CURVE } from '../../../core/theme/logo-geometry';
import { axeViolations } from '../../../../testing/test-helpers';
import { Logo } from './logo';

describe('Logo', () => {
  function render(size?: number) {
    const fixture = TestBed.createComponent(Logo);
    if (size) fixture.componentRef.setInput('size', size);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('dessine cinq barres et leur reflet à la taille demandée, caché aux lecteurs d’écran', async () => {
    const element = render(56);
    expect(element.getAttribute('aria-hidden')).toBe('true');
    expect(element.style.width).toBe('56px');
    expect(element.querySelector('svg')?.getAttribute('width')).toBe('56');
    const bars = element.querySelectorAll('.logo__bar');
    expect(bars).toHaveLength(5);
    expect(bars[2].getAttribute('height')).toBe(String(LOGO_BARS[2].height));
    expect(element.querySelectorAll('.logo__reflection')).toHaveLength(5);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('pose la courbe du temps total et ses cinq points, et découpe les barres sous eux', () => {
    const element = render();
    const curve = element.querySelector('.logo__curve:not(.logo__curve--cut)');
    expect(curve?.getAttribute('d')).toBe(LOGO_CURVE);
    expect(element.querySelectorAll('.logo__point:not(.logo__point--cut)')).toHaveLength(5);
    const mask = element.querySelector('mask');
    expect(mask?.querySelectorAll('.logo__curve--cut')).toHaveLength(1);
    expect(mask?.querySelectorAll('.logo__point--cut')).toHaveLength(5);
    expect(element.querySelector('.logo__bar')?.parentElement?.getAttribute('mask')).toBe(`url(#${mask?.id})`);
  });

  it('donne à chaque logo de la page son propre masque', () => {
    expect(render().querySelector('mask')?.id).not.toBe(render().querySelector('mask')?.id);
  });

  it('mesure 32 px par défaut, comme dans la coque', () => {
    expect(render().style.height).toBe('32px');
  });
});
