import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { systemInfo } from '../../../../testing/settings-fixtures';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { AboutSettings, countGroups } from './about-settings';

describe('onglet À propos', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AboutSettings], providers: [provideHttpClient(), provideHttpClientTesting(), ...provideTestOptimus()] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Carte « Mises à jour » (phase 27) : son état est lu une fois les informations affichées.
    for (const request of http.match('api/v1/updates')) request.flush(null, { status: 503, statusText: 'Indisponible' });
    http.verify();
  });

  it('présente l’application, la base et le volume des données, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(AboutSettings);
    TestBed.tick();
    http.expectOne('api/v1/system/info').flush(systemInfo);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    // Les nombres en français utilisent une espace insécable fine : remplacée pour la comparaison.
    const facts = Object.fromEntries([...element.querySelectorAll('dl > div')].map((line) => [line.querySelector('dt')?.textContent?.trim(), line.querySelector('dd')?.textContent?.trim().replace(/\s/g, ' ')]));
    // Version de l'application et état de la base en étiquettes, dans l'en-tête de leur carte.
    const titles = [...element.querySelectorAll('.p-card-title')].map((title) => title.textContent?.replace(/\s+/g, ' ').trim());
    expect(titles[0]).toContain('Version 0.1.0');
    expect(titles[1]).toContain('Joignable');
    expect(element.textContent).toContain('11.4.4-MariaDB');
    expect(facts).toMatchObject({
      'Source des données': 'Serveur Jellyfin',
      Backend: 'Node.js v26.0.0',
      Lectures: '4 297',
      Masquées: '2',
    });
    // Compteurs en trois groupes : Catalogue, Lectures, Stockage.
    expect([...element.querySelectorAll('.groups h3')].map((title) => title.textContent?.trim())).toEqual(['Catalogue', 'Lectures', 'Stockage']);
    expect(await axeViolations(element)).toEqual([]);
  });

  it('range les compteurs par sujet, et ne garde que la place si la base est injoignable', () => {
    const groups = countGroups(systemInfo.counts, '12 Mo');
    expect(groups.map((group) => [group.title, group.entries.map((entry) => entry.label)])).toEqual([
      ['Catalogue', ['Utilisateurs', 'Bibliothèques', 'Médias']],
      ['Lectures', ['Lectures', 'Masquées', 'Visionnages calculés']],
      ['Stockage', ['Place occupée', 'Événements bruts']],
    ]);
    expect(countGroups(null, '—')).toEqual([{ title: 'Stockage', entries: [{ label: 'Place occupée', value: '—' }] }]);
  });
});
