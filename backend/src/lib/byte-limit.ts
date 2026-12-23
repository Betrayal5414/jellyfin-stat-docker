import { Transform, type TransformCallback } from 'node:stream';

/** Interrompt un flux au-delà de `max` octets, avec l'erreur fournie par `tooLarge`. */
export class ByteLimit extends Transform {
  private total = 0;

  constructor(
    private readonly max: number,
    private readonly tooLarge: () => Error,
  ) {
    super();
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    this.total += chunk.length;
    if (this.total > this.max) callback(this.tooLarge());
    else callback(null, chunk);
  }
}
