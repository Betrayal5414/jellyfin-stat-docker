import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { MessageService } from '@openng/optimus-ui/api';
import { statsSettings } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { StatsSettings, computationLabel, timeZoneOptions } from './stats-settings';

describe('onglet Statistiques', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [StatsSettings], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(): Promise<{ fixture: ComponentFixture<StatsSettings>; element: HTMLElement }> {
    const fixture = TestBed.createComponent(StatsSettings);
    TestBed.tick();
    http.expectOne('api/v1/settings/stats').flush(statsSettings);
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  const settle = async (fixture: ComponentFixture<unknown>) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
  };

  it('affiche les seuils en vigueur et l’état du calcul, sans violation AXE', async () => {
    const { element } = await render();
    expect(element.querySelector<HTMLInputElement>('#duree-minimale')?.value).toBe('30 s');
    expect(element.querySelector<HTMLInputElement>('#seuil-termine')?.value).toBe('90 %');
    expect(element.querySelector<HTMLInputElement>('#fenetre-reprise')?.value).toBe('4 h');
    expect(element.textContent).toContain('Europe/Paris');
    // Carte d'état : voyant vert « à jour », sans barre de progression.
    expect(element.querySelector('.status')?.getAttribute('data-status')).toBe('ok');
    expect(element.querySelector('.status')?.textContent).toContain('Statistiques à jour');
    expect(element.querySelector('.status p-progressbar')).toBeNull();
    // Les nombres en français utilisent une espace insécable fine.
    expect(element.textContent?.replace(/\s/g, ' ')).toContain('1 234 visionnages calculés.');
    // Rien n'a changé : pas d'enregistrement possible.
    expect([...element.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.includes('Enregistrer'))?.disabled).toBe(true);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('enregistre les nouvelles valeurs et annonce la reconstruction', async () => {
    const { fixture } = await render();
    const component = fixture.componentInstance as unknown as { form: { controls: { completionPercent: { setValue(v: number): void; markAsDirty(): void } } } };
    component.form.controls.completionPercent.setValue(95);
    component.form.controls.completionPercent.markAsDirty();
    await settle(fixture);
    (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const request = http.expectOne((r) => r.method === 'PUT' && r.url === 'api/v1/settings/stats');
    expect(request.request.body).toEqual({ minPlaySeconds: 30, completionPercent: 95, completionRemainingMinutes: 10, resumeWindowHours: 4, resumeMinPercent: 5, resumeMaxDays: 30, watchDate: 'end', timezone: 'Europe/Paris' });
    request.flush({ ...statsSettings, settings: { ...statsSettings.settings, completionPercent: 95, version: 4 }, rebuildRequested: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
    http.expectOne('api/v1/settings/stats').flush({ ...statsSettings, settings: { ...statsSettings.settings, completionPercent: 95, version: 4 } });
    await settle(fixture);
  });

  it('détaille les modifications non enregistrées et les annule', async () => {
    const { fixture, element } = await render();
    const component = fixture.componentInstance as unknown as { form: { controls: { minPlaySeconds: { setValue(v: number): void; markAsDirty(): void } } } };
    component.form.controls.minPlaySeconds.setValue(240);
    component.form.controls.minPlaySeconds.markAsDirty();
    await settle(fixture);
    const status = element.querySelector('.status')!;
    expect(status.getAttribute('data-status')).toBe('dirty');
    expect(status.textContent).toContain('Modifications non enregistrées');
    expect(status.textContent).toContain('Durée minimale : 30 s → 240 s');
    [...element.querySelectorAll<HTMLButtonElement>('.status button')].find((button) => button.textContent?.includes('Annuler'))!.click();
    await settle(fixture);
    expect(element.querySelector<HTMLInputElement>('#duree-minimale')?.value).toBe('30 s');
    expect(element.querySelector('.status')?.getAttribute('data-status')).toBe('ok');
  });

  it('annonce par un toast la fin d’un recalcul suivi depuis l’onglet', async () => {
    const add = vi.spyOn(TestBed.inject(MessageService), 'add');
    const fixture = TestBed.createComponent(StatsSettings);
    TestBed.tick();
    http.expectOne('api/v1/settings/stats').flush({ ...statsSettings, state: { ...statsSettings.state, rebuildRunning: true } });
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).querySelector('.status')?.getAttribute('data-status')).toBe('rebuild');
    expect(add).not.toHaveBeenCalled();
    (fixture.componentInstance as unknown as { current: { reload(): void } }).current.reload();
    TestBed.tick();
    http.expectOne('api/v1/settings/stats').flush(statsSettings);
    await settle(fixture);
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ severity: 'success', summary: 'Statistiques recalculées' }));
  });

  it('n’envoie rien si une valeur sort des bornes', async () => {
    const { fixture } = await render();
    const component = fixture.componentInstance as unknown as { form: { controls: { minPlaySeconds: { setValue(v: number): void; markAsDirty(): void } } } };
    component.form.controls.minPlaySeconds.setValue(5000);
    component.form.controls.minPlaySeconds.markAsDirty();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture);
    http.expectNone((r) => r.method === 'PUT');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Vérifiez les valeurs');
  });

  it('décrit l’état du calcul', () => {
    expect(computationLabel({ ...statsSettings.state, rebuildRunning: true })).toBe('Reconstruction en cours…');
    expect(computationLabel({ ...statsSettings.state, outdatedCount: 1500 }).replace(/\s/g, ' ')).toBe('1 500 visionnages restent à recalculer avec les nouveaux paramètres.');
  });

  it('propose les fuseaux du navigateur, et toujours le fuseau en vigueur', () => {
    expect(timeZoneOptions('Europe/Paris')).toContain('Europe/Paris');
    expect(timeZoneOptions('Etc/Inconnu')).toContain('Etc/Inconnu');
  });
});
