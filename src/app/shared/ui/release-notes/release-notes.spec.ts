import { TestBed } from '@angular/core/testing';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { ReleaseNotes, parseInline, parseReleaseNotes } from './release-notes';

const NOTES = `### À savoir avant la mise à jour
- Migration **0013**, appliquée automatiquement.

### Points forts
- **Mises à jour.** Depuis \`Paramètres → À propos\`.
- Deuxième point.

### Détail

#### En direct
Un paragraphe
sur deux lignes.
<script>alert(1)</script>`;

describe('ReleaseNotes', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [ReleaseNotes], providers: provideTestOptimus() }));

  it('découpe gras et code dans une ligne', () => {
    expect(parseInline('**Gras.** puis `code` et fin')).toEqual([
      { kind: 'strong', text: 'Gras.' },
      { kind: 'text', text: ' puis ' },
      { kind: 'code', text: 'code' },
      { kind: 'text', text: ' et fin' },
    ]);
  });

  it('reconnaît titres, listes et paragraphes', () => {
    const blocks = parseReleaseNotes(NOTES);
    expect(blocks.map((block) => block.kind)).toEqual(['heading', 'list', 'heading', 'list', 'heading', 'heading', 'paragraph']);
    expect(blocks[3]).toMatchObject({ kind: 'list', items: [[{ kind: 'strong', text: 'Mises à jour.' }, { kind: 'text', text: ' Depuis ' }, { kind: 'code', text: 'Paramètres → À propos' }, { kind: 'text', text: '.' }], [{ kind: 'text', text: 'Deuxième point.' }]] });
    expect(blocks[5]).toMatchObject({ kind: 'heading', level: 4 });
  });

  it('affiche les notes sans interpréter de HTML, sans violation AXE', async () => {
    const fixture = TestBed.createComponent(ReleaseNotes);
    fixture.componentRef.setInput('notes', NOTES);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect([...element.querySelectorAll('h3')].map((title) => title.textContent?.trim())).toEqual(['À savoir avant la mise à jour', 'Points forts', 'Détail']);
    expect(element.querySelector('h4')?.textContent?.trim()).toBe('En direct');
    expect(element.querySelectorAll('li')).toHaveLength(3);
    expect(element.querySelector('strong')?.textContent).toBe('0013');
    expect(element.querySelector('script')).toBeNull();
    expect(element.textContent).toContain('<script>alert(1)</script>');
    expect(await axeViolations(element)).toEqual([]);
  });
});
