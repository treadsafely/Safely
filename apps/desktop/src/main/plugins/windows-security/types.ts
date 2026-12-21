export type HelloCredentialMode = 'create' | 'open';

export type HelloKeyBacking = 'hardware' | 'software' | 'unknown';

export type HelloSignResult =
    | { status: 'signed'; signature: Buffer; publicKey: Buffer }
    | { status: 'unsupported' | 'cancelled' | 'notFound' | 'failed' };

// one TBS context, opaque to JavaScript: closing it flushes every object and session loaded through it
export type TpmContext = { readonly tpmContext: unique symbol };

// `tbsResult` is Windows refusing to pass the command on; the TPM's own answer is inside `response`
export interface TpmReply {
    tbsResult: number;
    response: Buffer;
}

export interface WindowsTpm {
    openTpm(): TpmContext;
    submitTpmCommand(context: TpmContext, command: Buffer): Promise<TpmReply>;
    closeTpm(context: TpmContext): void;
}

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
}

// narrows who may open one of our processes: `null` is this one
export interface ProcessProtection {
    protectProcess(processId: number | null): void;
}

// the one native module carries all three
export type WindowsSecurity = WindowsHello & WindowsTpm & ProcessProtection;
