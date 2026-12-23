import { accentFirst, accentOrder, accentPalette, shadeRamp } from './chart-palettes';
import { similarColors } from './color-math';

describe('chart-palettes', () => {
  it('attribue à chaque accent l’accent puis les teintes d’Aura les plus éloignées, 7 couleurs', () => {
    expect(accentOrder('violet')).toEqual(['violet', 'lime', 'red', 'cyan', 'yellow', 'blue', 'teal']);
    expect(accentOrder('emerald')).toEqual(['emerald', 'pink', 'blue', 'yellow', 'cyan', 'purple', 'orange']);
    // Clair : nuance 600, 700 pour jaune, ambre et citron vert ; sombre : 400.
    expect(accentPalette('violet', false).slice(0, 2)).toEqual(['#7c3aed', '#4d7c0f']);
    expect(accentPalette('violet', true).slice(0, 2)).toEqual(['#a78bfa', '#a3e635']);
  });

  it('réordonne la palette d’un thème d’éditeur à partir de l’accent choisi, sans changer sa longueur', () => {
    // Everforest et l'accent rouge : rouge, puis la première couleur qui ne lui ressemble pas (vert), puis le reste.
    const chart = ['#a7c080', '#d699b6', '#7fbbb3', '#e69875', '#83c092', '#e67e80', '#dbbc7f'];
    const reordered = accentFirst(chart, '#e67e80');
    expect(reordered).toHaveLength(chart.length);
    expect(reordered.slice(0, 2)).toEqual(['#e67e80', '#a7c080']);
    expect(similarColors(reordered[0]!, reordered[1]!)).toBe(false);
  });

  it('étale le dégradé de l’accent sur le nombre de groupes demandé', () => {
    expect(shadeRamp('#a78bfa', true, 1)).toEqual(['#a78bfa']);
    const two = shadeRamp('#a78bfa', true, 2);
    const six = shadeRamp('#a78bfa', true, 6);
    expect(two[0]).toBe('#a78bfa');
    expect(six).toHaveLength(6);
    // Avec deux groupes, la seconde nuance est à l'extrémité, comme la dernière d'un dégradé à six.
    expect(two[1]).toBe(six[5]);
  });
});
