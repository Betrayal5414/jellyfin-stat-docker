import { Component, computed, input } from '@angular/core';
import type { StatsUserDetailDto } from '@contracts';
import { Tag } from '@openng/optimus-ui/tag';

/** Étiquettes d'un compte : administrateur, archivé (supprimé de Jellyfin), exclu des statistiques. */
@Component({
  selector: 'app-user-tags',
  imports: [Tag],
  templateUrl: './user-tags.html',
  styleUrl: './user-tags.css',
})
export class UserTags {
  readonly user = input.required<StatsUserDetailDto>();

  protected readonly tags = computed(() => {
    const user = this.user();
    const tags: { label: string; severity: 'secondary' | 'info' | 'warn'; title: string }[] = [];
    if (user.isAdministrator) tags.push({ label: $localize`Administrateur`, severity: 'info', title: $localize`Administrateur du serveur Jellyfin` });
    if (user.archived) tags.push({ label: $localize`Archivé`, severity: 'secondary', title: $localize`Compte supprimé de Jellyfin : son historique est conservé` });
    if (user.excludedFromStats) tags.push({ label: $localize`Exclu des statistiques`, severity: 'warn', title: $localize`Ses lectures restent dans l’historique mais ne sont pas comptées` });
    return tags;
  });
}
