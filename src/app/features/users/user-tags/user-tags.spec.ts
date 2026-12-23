import { TestBed } from '@angular/core/testing';
import type { StatsUserDetailDto } from '@contracts';
import { axeViolations, provideTestOptimus } from '../../../../testing/test-helpers';
import { UserTags } from './user-tags';

const user = (overrides: Partial<StatsUserDetailDto> = {}): StatsUserDetailDto => ({
  id: 'b1'.padEnd(32, '0'), name: 'Alice', primaryImageTag: null, archived: false, isAdministrator: false, excludedFromStats: false, ...overrides,
});

describe('UserTags', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [UserTags], providers: provideTestOptimus() }));

  async function render(value: StatsUserDetailDto) {
    const fixture = TestBed.createComponent(UserTags);
    fixture.componentRef.setInput('user', value);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('n’affiche rien pour un compte ordinaire', async () => {
    expect((await render(user())).querySelectorAll('p-tag')).toHaveLength(0);
  });

  it('signale administrateur, archivé et exclu, sans violation AXE', async () => {
    const element = await render(user({ isAdministrator: true, archived: true, excludedFromStats: true }));
    expect([...element.querySelectorAll('p-tag')].map((tag) => tag.textContent?.trim())).toEqual(['Administrateur', 'Archivé', 'Exclu des statistiques']);
    expect(await axeViolations(element)).toEqual([]);
  });
});
