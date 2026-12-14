export type HelloCredentialMode = 'create' | 'open';

export type HelloKeyBacking = 'hardware' | 'software' | 'unknown';

export type HelloSignResult =
    | { status: 'signed'; signature: Buffer; publicKey: Buffer }
    | { status: 'unsupported' | 'cancelled' | 'notFound' | 'failed' };

export interface WindowsHello {
    isSupported(): Promise<boolean>;
    sign(
        credentialName: string,
        mode: HelloCredentialMode,
        challenge: Buffer,
        windowHandle: Buffer | null
    ): Promise<HelloSignResult>;
    readKeyBacking(credentialName: string): Promise<HelloKeyBacking>;
    verifyPresence(windowHandle: Buffer | null, message: string): Promise<boolean>;
    deleteCredential(credentialName: string): Promise<void>;
    protectProcess(processId: number | null): void;
}
