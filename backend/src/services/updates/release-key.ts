/**
 * Clé publique de signature des versions (Ed25519, format PEM « PUBLIC KEY »), décision D15.
 *
 * GitHub Actions signe l'empreinte SHA-256 de chaque archive avec la clé privée correspondante
 * (secret `RELEASE_SIGNING_KEY`) ; l'application refuse d'installer une archive dont la signature ne
 * correspond pas à cette clé. Vide : les mises à jour depuis l'interface sont désactivées.
 * Création de la paire : guide de déploiement du serveur (non publié), « Mises à jour depuis l’application ».
 */
export const RELEASE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAUE1ZwzOo/tlhIq3iaDCynGY7Ro3pV0xmU88eL66RFk0=
-----END PUBLIC KEY-----
`;
