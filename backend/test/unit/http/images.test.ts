import { describe, expect, it } from 'vitest';
import { IMAGE_WIDTHS, snapWidth } from '../../../src/http/controllers/images.controller.js';
import { primaryTag } from '../../../src/http/controllers/items.controller.js';

describe('relais d’images', () => {
  it('arrondit la largeur demandée à la valeur servie supérieure (cache partagé)', () => {
    expect(snapWidth(16)).toBe(80);
    expect(snapWidth(80)).toBe(80);
    expect(snapWidth(100)).toBe(160);
    expect(snapWidth(300)).toBe(320);
    expect(snapWidth(4000)).toBe(IMAGE_WIDTHS.at(-1));
  });

  it('lit l’étiquette de l’affiche principale', () => {
    expect(primaryTag('{"Primary":"abc","Backdrop":["x"]}')).toBe('abc');
    expect(primaryTag('{"Backdrop":["x"]}')).toBeNull();
    expect(primaryTag('pas du json')).toBeNull();
    expect(primaryTag(null)).toBeNull();
  });
});
