import { Component, ElementRef, computed, input, signal, viewChild } from '@angular/core';
import type { PlaybackSessionDto } from '@contracts';
import { Tag } from '@openng/optimus-ui/tag';
import { playMethodLabel } from '../../pipes/format';
import { TranscodingDialog, dominantMethod, methodSeverity, type Severity } from '../transcoding-dialog/transcoding-dialog';

/**
 * Méthode qui résume des lectures : la plus lourde l'emporte (Transcodage, puis Flux direct, puis
 * Directe) ; les lectures sans méthode (rattrapage) sont ignorées ; « — » si aucune n'est connue.
 */
export function methodSummary(sessions: readonly PlaybackSessionDto[]): { label: string; severity: Severity; known: boolean } {
  const method = dominantMethod(sessions);
  return { label: playMethodLabel(method), severity: methodSeverity(method), known: method !== null };
}

/**
 * Étiquette de la méthode de lecture d'une ou de plusieurs lectures (`methodSummary`). Quand la méthode
 * est connue, l'étiquette est un bouton qui ouvre son détail (`app-transcoding-dialog`) ; le focus lui
 * revient à la fermeture.
 */
@Component({
  selector: 'app-method-tag',
  imports: [Tag, TranscodingDialog],
  templateUrl: './method-tag.html',
  styleUrl: './method-tag.css',
})
export class MethodTag {
  /** Lectures du visionnage (une seule pour une lecture), de la plus ancienne à la plus récente. */
  readonly sessions = input.required<PlaybackSessionDto[]>();

  private readonly summary = computed(() => methodSummary(this.sessions()));
  protected readonly label = computed(() => this.summary().label);
  protected readonly severity = computed(() => this.summary().severity);
  protected readonly detailed = computed(() => this.summary().known);
  protected readonly buttonLabel = computed(() => $localize`${this.label()}:method: : voir le détail`);

  protected readonly open = signal(false);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');

  protected onClosed(): void {
    this.open.set(false);
    this.trigger()?.nativeElement.focus();
  }
}
