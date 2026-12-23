/** Règles du compte de l'application, identiques à celles du serveur (services/auth/account-policy.ts). */
export const PASSWORD_MIN_LENGTH = 12;
export const USERNAME_MAX_LENGTH = 64;
/**
 * Lettres, chiffres, espace et `. _ @ -`, en commençant par une lettre ou un chiffre. Les espaces en
 * début de saisie sont tolérés : l'identifiant est envoyé sans eux (comme le fait le serveur).
 */
export const USERNAME_PATTERN = /^\s*[\p{L}\p{N}][\p{L}\p{N} ._@-]*$/u;
