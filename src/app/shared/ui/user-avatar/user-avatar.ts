import { activeLocale } from '../../../core/i18n/active-language';
import { Component, computed, input, linkedSignal } from '@angular/core';
import { Avatar } from '@openng/optimus-ui/avatar';
import { userImageUrl } from '../../../core/api/stats-query';

/**
 * Photo de profil d'un utilisateur (p-avatar d'Optimus), relayée depuis Jellyfin. Sans photo, ou si
 * elle ne se charge pas (mode démonstration, Jellyfin injoignable), l'initiale du nom la remplace.
 * Décoratif : le nom est toujours écrit à côté.
 */
@Component({
  selector: 'app-user-avatar',
  imports: [Avatar],
  templateUrl: './user-avatar.html',
  styleUrl: './user-avatar.css',
  host: { 'aria-hidden': 'true' },
})
export class UserAvatar {
  readonly userId = input.required<string>();
  readonly name = input.required<string>();
  /** Étiquette de la photo dans Jellyfin (`null` : pas de photo, aucune requête). */
  readonly imageTag = input<string | null>(null);
  readonly size = input<'small' | 'normal' | 'large' | 'xlarge'>('normal');
  /** Taille « small » : absente de p-avatar, obtenue par ses jetons. */
  protected readonly smallTokens = { root: { width: '1.25rem', height: '1.25rem', font: { size: '0.6875rem' } } };
  protected readonly avatarSize = computed(() => {
    const size = this.size();
    return size === 'small' ? 'normal' : size;
  });

  /** Échec de chargement, oublié quand l'utilisateur ou sa photo change. */
  protected readonly failed = linkedSignal({ source: () => `${this.userId()}:${this.imageTag()}`, computation: () => false });
  protected readonly image = computed(() => {
    const tag = this.imageTag();
    return tag && !this.failed() ? userImageUrl(this.userId(), tag) : undefined;
  });
  protected readonly initial = computed(() => this.name().trim().charAt(0).toLocaleUpperCase(activeLocale()) || '?');
}
