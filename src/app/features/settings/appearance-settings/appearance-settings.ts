import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ConfirmationService, type MenuItem } from '@openng/optimus-ui/api';
import { Button } from '@openng/optimus-ui/button';
import { Card } from '@openng/optimus-ui/card';
import { Menu } from '@openng/optimus-ui/menu';
import { RadioButton } from '@openng/optimus-ui/radiobutton';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import { Tooltip } from '@openng/optimus-ui/tooltip';
import { confirmDanger } from '../../../core/confirm/confirm-danger';
import { CHART_COLOR_MODES } from '../../../core/theme/chart-palettes';
import { CHART_SHAPES } from '../../../core/theme/chart-shapes';
import { SHARE_STYLES } from '../../../core/theme/share-styles';
import { ThemeService } from '../../../core/theme/theme.service';
import { THEME_MODES } from '../../../core/theme/theme-modes';
import type { ShareEntry } from '../../../interfaces/share-entry';
import type { ShareMeasure } from '../../../interfaces/share-measure';
import type { ThemeEntry } from '../../../interfaces/theme-entry';
import type { UiTheme } from '../../../interfaces/ui-theme';
import { shareEntries } from '../../../shared/ui/share-list/share-entries';
import { ShareList } from '../../../shared/ui/share-list/share-list';
import { ThemeSwatches } from '../../../shared/ui/theme-swatches/theme-swatches';
import { ThemeThumbnail } from '../../../shared/ui/theme-thumbnail/theme-thumbnail';
import { ColorPreview } from '../color-preview/color-preview';
import { ThemeNameDialog } from '../theme-name-dialog/theme-name-dialog';
import { SelectionPill } from '../../../shared/ui/selection-pill/selection-pill';

const HOUR_MS = 3_600_000;
/** Répartition d'exemple de l'aperçu : six bibliothèques, en heures et en visionnages. */
const SAMPLE_LIBRARIES: readonly [string, number, number][] = [
  ['Films', 34, 120],
  ['Séries', 28, 210],
  ['Animation', 14, 64],
  ['Documentaires', 10, 22],
  ['Concerts', 8, 9],
  ['Sport', 6, 14],
];

function sampleShares(measure: ShareMeasure): ShareEntry[] {
  return shareEntries(
    SAMPLE_LIBRARIES.map(([label, hours, count]) => ({ label, count, totalPlayMs: hours * HOUR_MS })),
    measure,
    'visionnage',
    { fold: true },
  );
}

/**
 * Onglet « Apparence », en trois cartes de même hauteur sur ordinateur :
 * - « Interface » : mode (un sélecteur à trois choix), thèmes en une seule liste avec leur vignette
 *   « Aa » et l'étoile du menu de la barre haute, bascule vers les thèmes enregistrés, puis couleur et
 *   surface au choix (verrouillées pour un thème d'éditeur, qui propose parfois ses accents) ;
 * - « Aperçu » : six graphiques de 1 à 6 couleurs et une répartition, dans le thème choisi ;
 * - « Graphiques » : couleurs (palette du thème ou dégradé), forme, présentation et mesure des répartitions.
 * Choix mémorisés dans ce navigateur, appliqués aussitôt.
 */
@Component({
  selector: 'app-appearance-settings',
  imports: [FormsModule, Button, Card, ColorPreview, Menu, RadioButton, SelectButton, SelectionPill, ShareList, ThemeNameDialog, ThemeSwatches, ThemeThumbnail, Tooltip],
  templateUrl: './appearance-settings.html',
  styleUrl: './appearance-settings.css',
})
export class AppearanceSettings {
  protected readonly theme = inject(ThemeService);
  private readonly confirmation = inject(ConfirmationService);
  protected readonly sampleShares = computed(() => sampleShares(this.theme.shareMeasure()));
  protected readonly modes = [...THEME_MODES];
  protected readonly colorModes = [...CHART_COLOR_MODES];
  protected readonly shapes = [...CHART_SHAPES];
  protected readonly shareStyles = [...SHARE_STYLES];
  protected readonly measures: { label: string; value: ShareMeasure }[] = [
    { label: 'Temps', value: 'time' },
    { label: 'Nombre', value: 'count' },
  ];
  /** Thèmes proposés dans le menu de la barre haute (étoile allumée). */
  protected readonly menuIds = computed(() => new Set(this.theme.menuThemes()));

  /** Liste affichée : tous les thèmes, ou ceux enregistrés. */
  protected readonly list = signal<'all' | 'saved'>('all');
  protected readonly listOptions = computed(() => {
    const saved = this.theme.customThemes().length;
    return [
      { label: `Thèmes - ${this.theme.entries().length - saved}`, value: 'all' },
      { label: `Enregistrés - ${saved}`, value: 'saved' },
    ];
  });
  protected readonly shown = computed<readonly ThemeEntry[]>(() =>
    this.theme.entries().filter((entry) => (this.list() === 'saved' ? entry.kind === 'custom' : entry.kind !== 'custom')),
  );

  /** Fenêtre du nom : enregistrer les couleurs en cours, ou renommer un thème enregistré. */
  protected readonly naming = signal<{ kind: 'create' } | { kind: 'rename'; theme: UiTheme } | null>(null);
  protected readonly namingHeader = computed(() => (this.naming()?.kind === 'rename' ? 'Renommer le thème' : 'Enregistrer comme thème'));
  protected readonly namingInitial = computed(() => {
    const naming = this.naming();
    return naming?.kind === 'rename' ? naming.theme.name : '';
  });

  /** Menu ⋮ d'un thème enregistré (un seul menu pour toutes les vignettes). */
  protected readonly menuItems = signal<MenuItem[]>([]);
  protected readonly openId = signal<string | null>(null);
  protected pendingId: string | null = null;

  protected openActions(event: Event, entry: ThemeEntry, menu: Menu): void {
    const item = this.theme.customThemes().find((custom) => custom.id === entry.id);
    if (!item) return;
    this.menuItems.set([
      { label: 'Renommer…', icon: 'ti ti-pencil', command: () => this.naming.set({ kind: 'rename', theme: item }) },
      { separator: true },
      { label: 'Supprimer', icon: 'ti ti-trash', command: () => void this.remove(item) },
    ]);
    this.pendingId = item.id;
    menu.toggle(event);
  }

  protected named(name: string): void {
    const naming = this.naming();
    if (naming?.kind === 'rename') this.theme.renameCustomTheme(naming.theme.id, name);
    else if (this.theme.saveCustomTheme(name)) this.list.set('saved');
  }

  private async remove(item: UiTheme): Promise<void> {
    const message = `Le thème « ${item.name} » sera retiré de la liste et du menu. Les couleurs affichées ne changent pas.`;
    if (await confirmDanger(this.confirmation, 'Supprimer ce thème ?', message)) this.theme.deleteCustomTheme(item.id);
  }
}
