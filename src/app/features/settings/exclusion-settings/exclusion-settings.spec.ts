import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { exclusions } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus, stubPhone } from '../../../../testing/test-helpers';
import { ExclusionSettings, draftFrom } from './exclusion-settings';

const [ALICE, TEST] = exclusions.users.map((user) => user.id) as [string, string];
const [FILMS, BOOKS] = exclusions.libraries.map((library) => library.id) as [string, string];

describe('onglet Exclusions', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ExclusionSettings], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.unstubAllGlobals();
  });

  async function render(): Promise<{ fixture: ComponentFixture<ExclusionSettings>; element: HTMLElement }> {
    const fixture = TestBed.createComponent(ExclusionSettings);
    TestBed.tick();
    http.expectOne('api/v1/settings/exclusions').flush(exclusions);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  /** Choix du filtre par état (p-togglebutton : rôle « button », pas un élément <button>). */
  const filter = (element: HTMLElement, label: string) =>
    [...element.querySelectorAll<HTMLElement>('p-selectbutton [role="button"]')].find((entry) => entry.textContent?.trim() === label)!;

  /** Titre de chaque carte et son étiquette : « Utilisateurs : 1 exclu sur 2 ». */
  const titles = (element: HTMLElement) =>
    [...element.querySelectorAll('.p-card-title')].map(
      (title) => `${title.querySelector('[role="heading"]')?.textContent?.trim()} : ${title.querySelector('p-tag')?.textContent?.trim()}`,
    );
  const button = (element: HTMLElement, label: string) =>
    [...element.querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent?.includes(label))!;

  it('présente utilisateurs et bibliothèques avec leur état, sans violation AXE', async () => {
    const { element } = await render();
    expect(element.querySelector<HTMLInputElement>(`#utilisateur-${ALICE}`)?.checked).toBe(true);
    expect(element.querySelector<HTMLInputElement>(`#utilisateur-${TEST}`)?.checked).toBe(false);
    expect(element.querySelector<HTMLInputElement>(`#bibliotheque-${FILMS}`)?.checked).toBe(true);
    // Livres : jamais parcourus, l'interrupteur est désactivé.
    expect(element.querySelector<HTMLInputElement>(`#bibliotheque-${BOOKS}`)?.disabled).toBe(true);
    expect(element.textContent).toContain('Non prise en charge');
    // Exclusions en vigueur : en étiquette dans l'en-tête de chaque carte.
    expect(titles(element)).toEqual(['Utilisateurs : 1 exclu sur 2', 'Bibliothèques : 0 non suivie sur 1']);
    expect(button(element, 'Enregistrer').disabled).toBe(true);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('résume les exclusions, cherche un utilisateur et les réintègre tous', async () => {
    const { fixture, element } = await render();
    expect(titles(element)[0]).toContain('1 exclu sur 2');
    // Recherche sans accents ni majuscules.
    const search = element.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'ALI';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(element.querySelector(`#utilisateur-${TEST}`)).toBeNull();
    expect(element.querySelector(`#utilisateur-${ALICE}`)).not.toBeNull();
    // Filtre « Exclus » (recherche vidée) : seul l'utilisateur exclu reste ; sa ligne a une photo ou une initiale.
    search.value = '';
    search.dispatchEvent(new Event('input'));
    filter(element, 'Exclus 1').click();
    await fixture.whenStable();
    expect(element.querySelector(`#utilisateur-${ALICE}`)).toBeNull();
    expect(element.querySelector(`#utilisateur-${TEST}`)).not.toBeNull();
    expect(element.querySelector('li app-user-avatar')).not.toBeNull();
    filter(element, 'Tous 2').click();
    await fixture.whenStable();
    button(element, 'Tout inclure').click();
    await fixture.whenStable();
    expect(titles(element)[0]).toContain('0 exclu sur 2');
    expect(button(element, 'Enregistrer').disabled).toBe(false);
  });

  it('enregistre les deux listes en une fois', async () => {
    const { fixture, element } = await render();
    element.querySelector<HTMLInputElement>(`#utilisateur-${TEST}`)!.click();
    element.querySelector<HTMLInputElement>(`#bibliotheque-${FILMS}`)!.click();
    await fixture.whenStable();
    // Les étiquettes suivent les choix en cours, avant l'enregistrement.
    expect(titles(element)).toEqual(['Utilisateurs : 0 exclu sur 2', 'Bibliothèques : 1 non suivie sur 1']);
    expect(button(element, 'Enregistrer').disabled).toBe(false);
    button(element, 'Enregistrer').click();
    TestBed.tick();
    const request = http.expectOne((r) => r.method === 'PUT' && r.url === 'api/v1/settings/exclusions');
    expect(request.request.body).toEqual({ excludedUserIds: [], untrackedLibraryIds: [FILMS] });
    request.flush({ ...exclusions, rebuildRequested: true });
    await fixture.whenStable();
  });

  it('annule les modifications non enregistrées', async () => {
    const { fixture, element } = await render();
    element.querySelector<HTMLInputElement>(`#utilisateur-${ALICE}`)!.click();
    await fixture.whenStable();
    button(element, 'Annuler').click();
    await fixture.whenStable();
    expect(element.querySelector<HTMLInputElement>(`#utilisateur-${ALICE}`)?.checked).toBe(true);
    expect(button(element, 'Enregistrer').disabled).toBe(true);
  });

  it('écrit les modifications en attente, et garde les choix après un échec', async () => {
    const { fixture, element } = await render();
    expect(element.querySelector('app-save-card')?.textContent).toContain('Exclusions à jour');
    element.querySelector<HTMLInputElement>(`#utilisateur-${ALICE}`)!.click();
    element.querySelector<HTMLInputElement>(`#bibliotheque-${FILMS}`)!.click();
    await fixture.whenStable();
    const card = element.querySelector('app-save-card')!;
    // Compte administrateur : précision raccourcie.
    expect(element.querySelector(`label[for="utilisateur-${ALICE}"]`)?.textContent).toContain('Exclu · Administrateur');
    expect(card.textContent).toContain('2 modifications non enregistrées');
    expect(card.textContent).toContain('Alice : exclu · Films : non suivie');
    button(element, 'Enregistrer').click();
    TestBed.tick();
    http.expectOne((r) => r.method === 'PUT').flush({ error: { code: 'INTERNAL', message: 'Base indisponible.' } }, { status: 500, statusText: 'Erreur' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    expect(card.textContent).toContain('Échec de l’enregistrement');
    expect(button(element, 'Réessayer').disabled).toBe(false);
    expect(element.querySelector<HTMLInputElement>(`#utilisateur-${ALICE}`)?.checked).toBe(false);
  });

  it('sur téléphone, montre l’enregistrement seulement quand il y a une modification, sans violation AXE', async () => {
    stubPhone(true);
    const { fixture, element } = await render();
    expect(element.querySelector('app-save-card')).toBeNull();
    element.querySelector<HTMLInputElement>(`#utilisateur-${ALICE}`)!.click();
    await fixture.whenStable();
    expect(element.querySelector('.sticky app-save-card')?.textContent).toContain('1 modification non enregistrée');
    expect(await axeViolations(element)).toEqual([]);
    button(element, 'Annuler').click();
    await fixture.whenStable();
    expect(element.querySelector('app-save-card')).toBeNull();
  });

  it('part des exclusions enregistrées', () => {
    const draft = draftFrom(exclusions);
    expect([...draft.excludedUserIds]).toEqual([TEST]);
    expect([...draft.untrackedLibraryIds]).toEqual([]);
  });
});
