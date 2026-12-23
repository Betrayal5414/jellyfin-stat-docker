/**
 * Règles du compte de l'application, communes à l'API (assistant, changement de mot de passe)
 * et à la commande de réinitialisation du mot de passe.
 */
export const USERNAME_MAX_LENGTH = 64;
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 1024;

/** Nom de compte : lettres, chiffres, espace et `. _ @ -`, 64 caractères au plus. */
export const USERNAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} ._@-]*$/u;
