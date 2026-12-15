import { TPM_REASON, TpmError } from './tpm-error';
import { TpmReader, TpmWriter } from './tpm-wire';
import type { TpmContext, WindowsTpm } from '../../../plugins/windows-security';

const NO_SESSIONS = 0x8001;
const SESSIONS = 0x8002;

const ALG_SHA256 = 0x000b;
const ALG_NULL = 0x0010;
const ALG_RSASSA = 0x0014;
const ALG_RSAPSS = 0x0016;

const RH_NULL = 0x40000007;
const SESSION_POLICY = 0x01;

/* the storage root key Windows provisions: its password is empty, and every object here is its child */
const STORAGE_ROOT_KEY = 0x81000001;

/* TPM 2.0 Library, Part 2, "TPM_CC" — the addon lets through these and nothing else */
const CC_CREATE = 0x153;
const CC_HMAC = 0x155;
const CC_LOAD = 0x157;
const CC_POLICY_SIGNED = 0x160;
const CC_FLUSH_CONTEXT = 0x165;
const CC_LOAD_EXTERNAL = 0x167;
const CC_READ_PUBLIC = 0x173;
const CC_START_AUTH_SESSION = 0x176;

const HEADER_LENGTH = 10;
const RESPONSE_CODE_OFFSET = 6;
const NONCE_LENGTH = 32;

export const TPM_CC_POLICY_SIGNED = CC_POLICY_SIGNED;

/* the pseudo-session that authorises with a password; ours are all empty */
export const PASSWORD_SESSION = 0x40000009;

export type TpmSignatureScheme = 'rsassa' | 'rsapss';

export interface TpmSignature {
    scheme: TpmSignatureScheme;
    bytes: Buffer;
}

export interface TpmObject {
    privateArea: Buffer;
    publicArea: Buffer;
}

export interface TpmPolicySession {
    handle: number;
    nonce: Buffer;
}

const SIGNATURE_ALG: Record<TpmSignatureScheme, number> = {
    rsassa: ALG_RSASSA,
    rsapss: ALG_RSAPSS
};

const emptyPasswordAuth = (writer: TpmWriter): TpmWriter =>
    writer.u32(9).u32(PASSWORD_SESSION).u16(0).u8(0).u16(0);

// the TPM 2.0 commands the sealed store needs, over one TBS context
export class TpmCommands {
    constructor(
        private readonly device: WindowsTpm,
        private readonly context: TpmContext
    ) {}

    public async hasStorageRootKey(): Promise<boolean> {
        try {
            await this.run('TPM2_ReadPublic', NO_SESSIONS, CC_READ_PUBLIC, body =>
                body.u32(STORAGE_ROOT_KEY)
            );

            return true;
        } catch (error) {
            if (error instanceof TpmError && error.is(TPM_REASON.handle)) {
                return false;
            }

            throw error;
        }
    }

    // a public key only, in no hierarchy: enough for the TPM to verify a signature under it
    public async loadExternal(publicArea: Buffer): Promise<{ handle: number; name: Buffer }> {
        const response = await this.run('TPM2_LoadExternal', NO_SESSIONS, CC_LOAD_EXTERNAL, body =>
            body.u16(0).sized(publicArea).u32(RH_NULL)
        );

        return { handle: response.u32(), name: Buffer.from(response.sized()) };
    }

    // no secret goes in: the TPM generates the object's own, and it never comes out
    public async create(publicArea: Buffer): Promise<TpmObject> {
        const response = await this.run('TPM2_Create', SESSIONS, CC_CREATE, body =>
            emptyPasswordAuth(body.u32(STORAGE_ROOT_KEY))
                .u16(4)
                .u16(0)
                .u16(0)
                .sized(publicArea)
                .u16(0)
                .u32(0)
        );

        response.u32();

        return {
            privateArea: Buffer.from(response.sized()),
            publicArea: Buffer.from(response.sized())
        };
    }

    public async load(object: TpmObject): Promise<number> {
        const response = await this.run('TPM2_Load', SESSIONS, CC_LOAD, body =>
            emptyPasswordAuth(body.u32(STORAGE_ROOT_KEY))
                .sized(object.privateArea)
                .sized(object.publicArea)
        );

        return response.u32();
    }

    public async startPolicySession(nonceCaller: Buffer): Promise<TpmPolicySession> {
        const response = await this.run(
            'TPM2_StartAuthSession',
            NO_SESSIONS,
            CC_START_AUTH_SESSION,
            body =>
                body
                    .u32(RH_NULL)
                    .u32(RH_NULL)
                    .sized(nonceCaller)
                    .u16(0)
                    .u8(SESSION_POLICY)
                    .u16(ALG_NULL)
                    .u16(ALG_SHA256)
        );

        const handle = response.u32();
        const nonce = Buffer.from(response.sized());

        if (nonce.length !== NONCE_LENGTH) {
            throw new Error('The TPM answered a session nonce of an unexpected length');
        }

        return { handle, nonce };
    }

    public async policySigned(
        session: TpmPolicySession,
        keyHandle: number,
        policyRef: Buffer,
        signature: TpmSignature
    ): Promise<void> {
        await this.run('TPM2_PolicySigned', NO_SESSIONS, CC_POLICY_SIGNED, body =>
            body
                .u32(keyHandle)
                .u32(session.handle)
                .sized(session.nonce)
                .u16(0)
                .sized(policyRef)
                .u32(0)
                .u16(SIGNATURE_ALG[signature.scheme])
                .u16(ALG_SHA256)
                .sized(signature.bytes)
        );
    }

    // `sessionHandle` authorises: a policy session, or PASSWORD_SESSION for the empty password
    public async hmac(keyHandle: number, sessionHandle: number, data: Buffer): Promise<Buffer> {
        const isPassword = sessionHandle === PASSWORD_SESSION;
        const response = await this.submit('TPM2_HMAC', SESSIONS, CC_HMAC, body =>
            body
                .u32(keyHandle)
                .u32(9)
                .u32(sessionHandle)
                .u16(0)
                .u8(isPassword ? 0 : 1)
                .u16(0)
                .sized(data)
                .u16(ALG_SHA256)
        );

        try {
            const reader = new TpmReader(response.subarray(HEADER_LENGTH));

            reader.u32();

            return Buffer.from(reader.sized());
        } finally {
            response.fill(0);
        }
    }

    public async flush(handle: number): Promise<void> {
        await this.run('TPM2_FlushContext', NO_SESSIONS, CC_FLUSH_CONTEXT, body =>
            body.u32(handle)
        );
    }

    private async run(
        command: string,
        tag: number,
        code: number,
        fill: (body: TpmWriter) => TpmWriter
    ): Promise<TpmReader> {
        return new TpmReader((await this.submit(command, tag, code, fill)).subarray(HEADER_LENGTH));
    }

    private async submit(
        command: string,
        tag: number,
        code: number,
        fill: (body: TpmWriter) => TpmWriter
    ): Promise<Buffer> {
        const body = fill(new TpmWriter()).bytes();
        const header = new TpmWriter()
            .u16(tag)
            .u32(HEADER_LENGTH + body.length)
            .u32(code);
        const reply = await this.device.submitTpmCommand(
            this.context,
            Buffer.concat([header.bytes(), body])
        );

        if (reply.tbsResult !== 0) {
            throw new TpmError(command, reply.tbsResult);
        }

        if (reply.response.length < HEADER_LENGTH) {
            throw new Error(`${command} was answered without a header`);
        }

        const responseCode = reply.response.readUInt32BE(RESPONSE_CODE_OFFSET);

        if (responseCode !== 0) {
            throw new TpmError(command, responseCode);
        }

        return reply.response;
    }
}

// closing the context is what flushes the objects and sessions of an operation, on every path
export async function withTpm<T>(
    device: WindowsTpm,
    run: (commands: TpmCommands) => Promise<T>
): Promise<T> {
    const context = device.openTpm();

    try {
        return await run(new TpmCommands(device, context));
    } finally {
        device.closeTpm(context);
    }
}
