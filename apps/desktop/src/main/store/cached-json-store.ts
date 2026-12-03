import type { ScopedCodec } from './json-store';
import { JsonStore } from './json-store';
import type { CacheableScope } from './types';

export class CachedJsonStore extends JsonStore {
    private data: Map<string, string> | null = null;

    constructor(filePath: string, codec?: ScopedCodec<CacheableScope>) {
        super(filePath, codec);
    }

    protected override load(): Promise<Map<string, string>> {
        return this.data ? Promise.resolve(this.data) : super.load();
    }

    protected override async readFile(): Promise<Map<string, string>> {
        this.data ??= await super.readFile();

        return this.data;
    }

    protected override async writeFile(next: Map<string, string>): Promise<void> {
        await super.writeFile(next);
        this.data = next;
    }

    protected override async removeFile(): Promise<void> {
        await super.removeFile();
        this.data = null;
    }
}
