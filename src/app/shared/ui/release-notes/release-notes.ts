import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import type { ReleaseNoteBlock } from '../../../interfaces/release-note-block';
import type { ReleaseNoteInline } from '../../../interfaces/release-note-inline';

/** Gras et code dans une ligne ; le reste est du texte. */
const INLINE = /\*\*(.+?)\*\*|`([^`]+)`/g;

export function parseInline(line: string): ReleaseNoteInline[] {
  const parts: ReleaseNoteInline[] = [];
  let last = 0;
  for (const match of line.matchAll(INLINE)) {
    if (match.index > last) parts.push({ kind: 'text', text: line.slice(last, match.index) });
    parts.push(match[1] !== undefined ? { kind: 'strong', text: match[1] } : { kind: 'code', text: match[2] ?? '' });
    last = match.index + match[0].length;
  }
  if (last < line.length) parts.push({ kind: 'text', text: line.slice(last) });
  return parts;
}

/**
 * Notes de version (section du changelog, Markdown simple) découpées en blocs : titres `###` et `####`,
 * listes à puces `-`, paragraphes. Les titres de niveau 1 et 2 (nom de la version) sont ignorés ; le
 * reste du Markdown est affiché tel quel, comme du texte.
 */
export function parseReleaseNotes(notes: string): ReleaseNoteBlock[] {
  const blocks: ReleaseNoteBlock[] = [];
  let list: ReleaseNoteInline[][] | null = null;
  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', content: parseInline(paragraph.join(' ')) });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push({ kind: 'list', items: list });
    list = null;
  };
  for (const raw of notes.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    const item = /^[-*]\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1]!.length;
      if (level >= 3) blocks.push({ kind: 'heading', level: level === 3 ? 3 : 4, content: parseInline(heading[2]!) });
    } else if (item) {
      flushParagraph();
      (list ??= []).push(parseInline(item[1]!));
    } else if (line === '') {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return blocks;
}

/**
 * Notes d'une version (Paramètres → À propos), mises en forme sans HTML brut : le texte passe par le
 * gabarit, il ne peut donc rien injecter dans la page.
 */
@Component({
  selector: 'app-release-notes',
  imports: [NgTemplateOutlet],
  templateUrl: './release-notes.html',
  styleUrl: './release-notes.css',
})
export class ReleaseNotes {
  readonly notes = input.required<string>();
  protected readonly blocks = computed(() => parseReleaseNotes(this.notes()));
}
