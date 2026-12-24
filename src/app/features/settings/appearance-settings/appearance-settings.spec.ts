import { TestBed } from '@angular/core/testing';
import { ConfirmationService } from '@openng/optimus-ui/api';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { PAGE_RELOAD } from '../../../core/i18n/language.service';
import { EDITOR_THEMES } from '../../../core/theme/editor-themes';
import { ThemeService } from '../../../core/theme/theme.service';
import { DEFAULT_MENU_THEMES, UI_THEMES } from '../../../core/theme/ui-themes';
import { AppearanceSettings } from './appearance-settings';

describe('onglet Apparence', { timeout: 15_000 }, () => {
  const reload = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    reload.mockReset();
    TestBed.configureTestingModule({
      imports: [AppearanceSettings],
      providers: [...provideTestOptimus(), ConfirmationService, { provide: PAGE_RELOAD, useValue: reload }],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(AppearanceSettings);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  /** Bouton d'un sélecteur (p-selectbutton) d'après son texte. */
  const option = (element: HTMLElement, text: string) =>
    [...element.querySelectorAll<HTMLElement>('p-selectbutton [role="button"], p-selectbutton button')].find((button) => button.textContent?.trim() === text)!;

  it('présente l’interface, l’aperçu puis les graphiques, sans violation AXE', async () => {
    const { element } = await render();
    expect([...element.querySelectorAll('.p-card-title[role="heading"]')].map((title) => title.textContent?.trim())).toEqual(['Interface', 'Aperçu', 'Graphiques']);
    // Pas de sous-titre sous les cartes.
    expect(element.querySelector('.p-card-subtitle')).toBeNull();
    expect([...element.querySelectorAll('[role="heading"][aria-level="3"]')].map((title) => title.textContent?.trim())).toEqual([
      'Langue', 'Mode', 'Thème', 'Personnaliser', '1 couleur', '2 couleurs', '3 couleurs', '4 couleurs', '5 couleurs', '6 couleurs', 'Répartition par bibliothèque',
    ]);
    // Une seule liste : thèmes de l'application, puis thèmes d'éditeurs.
    const themes = [...element.querySelectorAll<HTMLInputElement>('input[name="ui-theme"]')];
    expect(themes.map((radio) => radio.id)).toEqual([...UI_THEMES, ...EDITOR_THEMES].map((item) => `theme-${item.id}`));
    expect(themes.find((radio) => radio.checked)?.id).toBe('theme-twilight');
    expect(option(element, `Thèmes - ${UI_THEMES.length + EDITOR_THEMES.length}`)).toBeDefined();
    expect(option(element, 'Enregistrés - 0')).toBeDefined();
    const stars = [...element.querySelectorAll<HTMLButtonElement>('button[aria-label$=" dans le menu"]')];
    expect(stars.filter((star) => star.getAttribute('aria-pressed') === 'true')).toHaveLength(DEFAULT_MENU_THEMES.length);
    expect(element.querySelectorAll('app-share-list')).toHaveLength(1);
    expect(element.querySelector('app-theme-swatches input[name="settings-theme-primary"]')).not.toBeNull();
    expect(await axeViolations(element)).toEqual([]);
  });

  it('change de langue depuis la carte « Interface »', async () => {
    const { element } = await render();
    expect(option(element, 'Français')).toBeDefined();
    option(element, 'English').click();
    expect(localStorage.getItem('jfs-language')).toBe('en');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('applique et mémorise le mode, les couleurs, la forme et les répartitions', async () => {
    const { fixture, element } = await render();
    const theme = TestBed.inject(ThemeService);
    option(element, 'Système').click();
    option(element, 'Dégradé').click();
    option(element, 'Aires empilées').click();
    option(element, 'Barres pleines').click();
    option(element, 'Nombre').click();
    await fixture.whenStable();
    expect([theme.mode(), theme.chartColorMode(), theme.chartShape(), theme.shareStyle(), theme.shareMeasure()]).toEqual(['system', 'shades', 'stacked', 'filled', 'count']);
    expect(localStorage.getItem('jfs-chart-colors')).toBe('shades');
    expect(localStorage.getItem('jfs-chart-shape')).toBe('stacked');
    expect(localStorage.getItem('jfs-share-style')).toBe('filled');
    expect(localStorage.getItem('jfs-share-measure')).toBe('count');
  });

  it('applique un thème de l’application ou d’éditeur, et met un thème dans le menu ou l’en retire', async () => {
    const { fixture, element } = await render();
    const theme = TestBed.inject(ThemeService);
    element.querySelector<HTMLInputElement>('#theme-ember')!.click();
    await fixture.whenStable();
    expect([theme.primary(), theme.surface(), theme.currentId()]).toEqual(['orange', 'stone', 'ember']);
    element.querySelector<HTMLInputElement>('#theme-gruvbox')!.click();
    await fixture.whenStable();
    expect(theme.currentId()).toBe('gruvbox');
    // Thème d'éditeur sans accents : « Personnaliser » et l'enregistrement disparaissent.
    expect(element.textContent).not.toContain('Personnaliser');
    expect([...element.querySelectorAll('button')].some((button) => button.textContent?.includes('Enregistrer comme thème'))).toBe(false);
    // Avec accents : seulement ses accents.
    element.querySelector<HTMLInputElement>('#theme-catppuccin')!.click();
    await fixture.whenStable();
    expect(element.textContent).toContain('Personnaliser');
    expect(element.querySelectorAll('input[name="settings-theme-accent"]')).toHaveLength(5);
    expect(element.querySelector('input[name="settings-theme-surface"]')).toBeNull();

    const star = element.querySelector<HTMLButtonElement>('button[aria-label="Ember dans le menu"]')!;
    const icon = () => star.querySelector('.p-button-icon')!.classList;
    expect(star.getAttribute('aria-pressed')).toBe('false');
    expect(icon().contains('ti-star')).toBe(true);
    star.click();
    await fixture.whenStable();
    expect(theme.menuThemes()).toContain('ember');
    expect(star.getAttribute('aria-pressed')).toBe('true');
    expect(icon().contains('ti-star-filled')).toBe(true);
    star.click();
    await fixture.whenStable();
    expect(theme.menuThemes()).not.toContain('ember');
  });

  it('enregistre les couleurs en cours, montre la liste des thèmes enregistrés, puis supprime le thème par son menu', async () => {
    const { fixture, element } = await render();
    const theme = TestBed.inject(ThemeService);
    const saveButton = () => [...element.querySelectorAll('button')].find((button) => button.textContent?.includes('Enregistrer comme thème'))!;
    expect(saveButton().disabled).toBe(true);
    // Aucun texte d'aide sous « Personnaliser ».
    expect(element.textContent).not.toContain('Ces couleurs sont celles du thème');

    option(element, 'Enregistrés - 0').click();
    await fixture.whenStable();
    expect(element.textContent).toContain('Aucun thème enregistré.');

    theme.setPrimary('lime');
    await fixture.whenStable();
    saveButton().click();
    await fixture.whenStable();
    const field = document.body.querySelector<HTMLInputElement>('#nom-theme')!;
    field.value = 'Doré';
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    [...document.body.querySelectorAll<HTMLButtonElement>('.p-dialog button')].find((button) => button.textContent?.trim() === 'Enregistrer')!.click();
    await fixture.whenStable();

    const saved = theme.customThemes()[0]!;
    expect(saved.name).toBe('Doré');
    // La liste des thèmes enregistrés s'affiche, avec le nouveau thème coché.
    expect([...element.querySelectorAll<HTMLInputElement>('input[name="ui-theme"]')].map((radio) => radio.id)).toEqual([`theme-${saved.id}`]);
    expect(element.querySelector<HTMLInputElement>(`#theme-${saved.id}`)!.checked).toBe(true);
    expect(await axeViolations(element)).toEqual([]);

    // Suppression par le menu ⋮, confirmation acceptée.
    const confirmation = TestBed.inject(ConfirmationService);
    const confirm = vi.spyOn(confirmation, 'confirm').mockImplementation((options) => {
      options.accept?.();
      return confirmation;
    });
    element.querySelector<HTMLButtonElement>('button[aria-label="Actions sur le thème Doré"]')!.click();
    await fixture.whenStable();
    [...document.body.querySelectorAll<HTMLElement>('.p-menu-item-link')].find((item) => item.textContent?.includes('Supprimer'))!.click();
    await fixture.whenStable();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ header: 'Supprimer ce thème ?' }));
    expect(theme.customThemes()).toEqual([]);
    expect(theme.primary()).toBe('lime');
  });
});
