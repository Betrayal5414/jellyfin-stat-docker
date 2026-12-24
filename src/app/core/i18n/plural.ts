import { activeLocale } from './active-language';

/** Formes d'un mot : `one` au singulier, `other` sinon (règles de pluriel de la langue active). */
export interface PluralForms {
  one: string;
  other: string;
}

/** Le mot accordé avec `count` : « lecture » ou « lectures », « play » ou « plays ». */
export function pluralForm(count: number, forms: PluralForms): string {
  return new Intl.PluralRules(activeLocale()).select(count) === 'one' ? forms.one : forms.other;
}

/** Le nombre suivi du mot accordé : « 1 234 lectures », « 0 plays ». */
export function countLabel(count: number, forms: PluralForms): string {
  return `${count.toLocaleString(activeLocale())} ${pluralForm(count, forms)}`;
}
