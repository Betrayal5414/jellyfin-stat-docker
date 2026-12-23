import { effectiveShape, isStackedShape, shapeDataset } from './chart-shapes';

describe('formes des graphiques', () => {
  it('garde les barres pour « Mélangé » et pour moins de 5 points', () => {
    expect(effectiveShape('stacked', false, 30)).toBe('stacked');
    expect(effectiveShape('line', true, 30)).toBe('bar');
    expect(effectiveShape('overlap', false, 4)).toBe('bar');
    expect(effectiveShape('overlap', false, 5)).toBe('overlap');
  });

  it('empile les aires sur la série précédente et dessine des courbes lissées sans points', () => {
    expect(shapeDataset('stacked', '#059669', 0)).toMatchObject({ type: 'line', fill: 'origin', tension: 0.4, pointRadius: 0 });
    expect(shapeDataset('stacked', '#059669', 2)).toMatchObject({ fill: '-1' });
    expect(shapeDataset('overlap', '#059669', 2)).toMatchObject({ fill: 'origin' });
    expect(shapeDataset('line', '#059669', 1)).toMatchObject({ type: 'line', fill: false, borderColor: '#059669' });
    expect(shapeDataset('bar', '#059669', 1)).toMatchObject({ type: 'bar', backgroundColor: '#059669' });
    expect([isStackedShape('bar'), isStackedShape('stacked'), isStackedShape('overlap'), isStackedShape('line')]).toEqual([true, true, false, false]);
  });
});
