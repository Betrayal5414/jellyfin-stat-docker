/**
 * Réglages `[pt]` d'un `p-selectbutton` étalé sur toute la largeur d'un téléphone : marges latérales
 * réduites, pour que toutes les options tiennent sur une ligne, et boutons plus hauts, pour le doigt.
 * Sous 22rem (320 px, les plus petits téléphones) : texte plus petit, sans marge. Sans effet sur un écran
 * plus large. À poser avec `class="max-sm:w-full"` et
 * `styleClass="max-sm:flex-auto max-sm:text-sm"` (largeur de chaque bouton selon son texte).
 */
export const PHONE_BUTTONS_PT = { pcToggleButton: { content: { class: 'max-sm:px-1 max-sm:py-2 max-sm:whitespace-nowrap max-[22rem]:px-0 max-[22rem]:text-xs' } } };
