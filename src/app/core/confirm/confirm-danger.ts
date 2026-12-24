import type { ConfirmationService } from '@openng/optimus-ui/api';

/**
 * Demande confirmation d'une action destructive dans la fenêtre commune (`p-confirmdialog` de
 * `App`) : bouton rouge, focus sur « Annuler ». Résout `true` si l'action est confirmée ;
 * Échap, la croix ou « Annuler » résolvent `false`.
 */
export function confirmDanger(confirmation: ConfirmationService, header: string, message: string, acceptLabel = $localize`Supprimer`): Promise<boolean> {
  return new Promise((resolve) => {
    confirmation.confirm({
      header,
      message,
      icon: 'ti ti-alert-triangle',
      acceptLabel,
      rejectLabel: $localize`Annuler`,
      acceptButtonProps: { severity: 'danger' },
      rejectButtonProps: { severity: 'secondary', text: true },
      defaultFocus: 'reject',
      accept: () => resolve(true),
      reject: () => resolve(false),
    });
  });
}
