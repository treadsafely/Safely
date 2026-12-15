export class TpmWriter {
    private readonly parts: Buffer[] = [];

    public u8(value: number): this {
        this.parts.push(Buffer.from([value]));

        return this;
    }

    public u16(value: number): this {
        const part = Buffer.alloc(2);

        part.writeUInt16BE(value);
        this.parts.push(part);

        return this;
    }

    public u32(value: number): this {
        const part = Buffer.alloc(4);

        part.writeUInt32BE(value);
        this.parts.push(part);

        return this;
    }

    public raw(bytes: Buffer): this {
        this.parts.push(bytes);

        return this;
    }

    // a TPM2B: a two-byte length, then the bytes
    public sized(bytes: Buffer): this {
        return this.u16(bytes.length).raw(bytes);
    }

    public bytes(): Buffer {
        return Buffer.concat(this.parts);
    }
}

export class TpmReader {
    private offset = 0;

    constructor(private readonly data: Buffer) {}

    public get isAtEnd(): boolean {
        return this.offset === this.data.length;
    }

    // a view, not a copy: whoever wipes the response wipes what was taken from it
    public take(length: number): Buffer {
        if (this.offset + length > this.data.length) {
            throw new Error('A TPM structure is shorter than its fields');
        }

        const bytes = this.data.subarray(this.offset, this.offset + length);

        this.offset += length;

        return bytes;
    }

    public u16(): number {
        return this.take(2).readUInt16BE();
    }

    public u32(): number {
        return this.take(4).readUInt32BE();
    }

    public sized(): Buffer {
        return this.take(this.u16());
    }
}
