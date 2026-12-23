import { applyFavicon } from './favicon';
import { ICON_BARS, LOGO_BARS, LOGO_CURVE, LOGO_POINTS, LOGO_REFLECTIONS, iconSvg } from './logo-geometry';

describe('logo et icône d’onglet', () => {
  afterEach(() => document.head.querySelectorAll('link[rel="icon"]').forEach((link) => link.remove()));

  it('pose cinq barres sur une ligne, la plus haute au milieu, et leur reflet au tiers de leur hauteur', () => {
    expect(LOGO_BARS).toHaveLength(5);
    expect(new Set(LOGO_BARS.map((bar) => bar.y + bar.height))).toEqual(new Set([31]));
    expect(LOGO_BARS[2].height).toBe(26);
    expect(LOGO_REFLECTIONS.map((bar) => bar.y)).toEqual([33.5, 33.5, 33.5, 33.5, 33.5]);
    expect(LOGO_REFLECTIONS[2].height).toBe(9);
  });

  it('passe la courbe par un point au-dessus du milieu de chaque barre', () => {
    expect(LOGO_POINTS.map((point) => point.x)).toEqual(LOGO_BARS.map((bar) => Math.round((bar.x + bar.width / 2) * 100) / 100));
    expect(LOGO_CURVE.startsWith(`M${LOGO_POINTS[0].x} ${LOGO_POINTS[0].y}`)).toBe(true);
    expect(LOGO_CURVE.match(/ C/g)).toHaveLength(4);
  });

  it('réduit l’icône de l’onglet aux cinq barres, sur une grille de 3 (1 px en 16 px)', () => {
    expect(ICON_BARS.map((bar) => bar.height)).toEqual([21, 33, 42, 30, 24]);
    expect(new Set(ICON_BARS.map((bar) => bar.y + bar.height))).toEqual(new Set([45]));
    expect(ICON_BARS.map((bar) => bar.x)).toEqual([3, 12, 21, 30, 39]);
    expect(ICON_BARS.every((bar) => bar.width === 6 && bar.radius === 3)).toBe(true);
  });

  it('dessine l’icône sans reflet, ni courbe, ni points', () => {
    const svg = iconSvg('#a78bfa');
    expect(svg).toContain('fill="#a78bfa"');
    expect(svg.match(/<rect /g)).toHaveLength(5);
    expect(svg).not.toMatch(/<path|<circle|<mask|opacity/);
  });

  it('remplace l’icône SVG de l’onglet sans toucher à favicon.ico', () => {
    const ico = document.createElement('link');
    Object.assign(ico, { rel: 'icon', type: 'image/x-icon', href: 'favicon.ico' });
    const svg = document.createElement('link');
    Object.assign(svg, { rel: 'icon', type: 'image/svg+xml', href: 'icon.svg' });
    document.head.append(svg, ico);

    applyFavicon(document, '#8b5cf6');
    expect(svg.href).toBe(`data:image/svg+xml,${encodeURIComponent(iconSvg('#8b5cf6'))}`);
    expect(ico.getAttribute('href')).toBe('favicon.ico');
    expect(document.head.querySelectorAll('link[rel="icon"]')).toHaveLength(2);
  });

  it('crée l’icône SVG si la page n’en a pas', () => {
    applyFavicon(document, '#10b981');
    const link = document.head.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
    expect(decodeURIComponent(link!.href)).toContain('fill="#10b981"');
  });
});
