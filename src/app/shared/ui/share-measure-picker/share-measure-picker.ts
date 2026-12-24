import { Component, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SelectButton } from '@openng/optimus-ui/selectbutton';
import type { ShareMeasure } from '../../../interfaces/share-measure';
import { SelectionPill } from '../selection-pill/selection-pill';

let nextId = 0;

/** Choix de la mesure des répartitions : part du temps de visionnage ou part du nombre. */
@Component({
  selector: 'app-share-measure-picker',
  imports: [FormsModule, SelectButton, SelectionPill],
  templateUrl: './share-measure-picker.html',
  styleUrl: './share-measure-picker.css',
})
export class ShareMeasurePicker {
  readonly measure = model<ShareMeasure>('time');

  protected readonly labelId = `mesure-repartition-${nextId++}`;
  protected readonly options: { label: string; value: ShareMeasure }[] = [
    { label: $localize`Temps`, value: 'time' },
    { label: $localize`Nombre`, value: 'count' },
  ];
}
