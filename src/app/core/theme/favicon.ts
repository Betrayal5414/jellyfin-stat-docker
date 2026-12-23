import { iconSvg } from './logo-geometry';

/**
 * Remplace l'icône SVG de l'onglet par les barres du logo dans la couleur donnée (Chrome, Edge, Firefox).
 * Safari n'affiche pas les icônes SVG : il garde `favicon.ico`, fixe.
 */
export function applyFavicon(document: Document, color: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    document.head.prepend(link);
  }
  link.href = `data:image/svg+xml,${encodeURIComponent(iconSvg(color))}`;
}
