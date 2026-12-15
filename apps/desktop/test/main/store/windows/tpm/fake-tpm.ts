import {
    constants,
    createHash,
    createHmac,
    createPublicKey,
    randomBytes,
    verify
} from 'node:crypto';
import type { KeyObject } from 'node:crypto';

import type {
    TpmContext,
    TpmReply,
    WindowsTpm
} from '../../../../../src/main/plugins/windows-security';
import { TpmReader, TpmWriter } from '../../../../../src/main/store/windows/tpm/tpm-wire';

const NO_SESSIONS = 0x8001;
const SESSIONS = 0x8002;

const CC_CREATE = 0x153;
const CC_HMAC = 0x155;
const CC_LOAD = 0x157;
const CC_POLICY_SIGNED = 0x160;
const CC_FLUSH_CONTEXT = 0x165;
const CC_LOAD_EXTERNAL = 0x167;
const CC_READ_PUBLIC = 0x173;
const CC_START_AUTH_SESSION = 0x176;

const ALG_RSASSA = 0x0014;

const PASSWORD_SESSION = 0x40000009;

const ATTRIBUTE_SENSITIVE_DATA_ORIGIN = 0x20;
const ATTRIBUTE_USER_WITH_AUTH = 0x40;

const SESSION_CONTINUE = 0x01;

// the codes a TPM 2.0 answers in these places, with the parameter or session they blame
const RC_HANDLE = 0x18b;
const RC_ATTRIBUTES = 0x2c2;
const RC_RETRY = 0x922;
const RC_NONCE = 0x1cf;
const RC_INTEGRITY = 0x1df;
const RC_AUTH_UNAVAILABLE = 0x12f;
const RC_SCHEME = 0x5d2;
const RC_SIGNATURE = 0x5db;
const RC_POLICY_FAIL = 0x99d;

const TBS_E_INVALID_CONTEXT = 0x80284004;
const TBS_E_TPM_NOT_FOUND = 0x8028400f;
const TPM_E_COMMAND_BLOCKED = 0x80280400;

type Verifier = { kind: 'verifier'; key: KeyObject; name: Buffer };
type HmacKey = { kind: 'hmacKey'; secret: Buffer; policy: Buffer; isPasswordAllowed: boolean };
type Session = { nonce: Buffer; digest: Buffer };

interface Context {
    isClosed: boolean;
    objects: Map<number, Verifier | HmacKey>;
    sessions: Map<number, Session>;
}

export interface FakeTpm extends WindowsTpm {
    readonly commands: number[];
    readonly openContextCount: number;
    remove(): void;
    removeStorageRootKey(): void;
    block(commandCode: number): void;
    refusePss(): void;
    answerRetry(commandCode: number): void;
}

class Refusal extends Error {
    constructor(public readonly code: number) {
        super(`refused with 0x${code.toString(16)}`);
    }
}

const sha256 = (...parts: Buffer[]): Buffer =>
    createHash('sha256').update(Buffer.concat(parts)).digest();

function publicAreaFields(publicArea: Buffer): { attributes: number; policy: Buffer } {
    const reader = new TpmReader(publicArea);

    reader.u16();
    reader.u16();

    return { attributes: reader.u32(), policy: Buffer.from(reader.sized()) };
}

function verifierOf(publicArea: Buffer): Verifier {
    const reader = new TpmReader(publicArea);

    reader.take(16);

    const exponent = reader.u32() || 65537;
    const modulus = reader.sized();
    const exponentBytes = Buffer.alloc(4);

    exponentBytes.writeUInt32BE(exponent);

    return {
        kind: 'verifier',
        key: createPublicKey({
            format: 'jwk',
            key: {
                kty: 'RSA',
                n: modulus.toString('base64url'),
                e: exponentBytes.toString('base64url')
            }
        }),
        name: Buffer.concat([Buffer.from([0x00, 0x0b]), sha256(publicArea)])
    };
}

// a model of the eight commands the store sends, exact in what the store relies on: who may use a key, and what a refusal looks like. The same tests run against swtpm when SAFELY_SWTPM is set.
export function createFakeTpm(): FakeTpm {
    const seed = randomBytes(32);
    const commands: number[] = [];
    const blocked = new Set<number>();
    const contexts = new Set<Context>();
    let isPresent = true;
    let hasStorageRootKey = true;
    let isPssRefused = false;
    const retried = new Set<number>();
    let nextHandle = 0x80000000;

    /* no cipher of node:crypto in here: the backend tests watch every chunk a Decipheriv hands back */
    const padOf = (iv: Buffer): Buffer =>
        createHmac('sha256', seed).update('pad').update(iv).digest();

    const macOf = (iv: Buffer, masked: Buffer, publicArea: Buffer): Buffer =>
        createHmac('sha256', seed)
            .update('mac')
            .update(iv)
            .update(masked)
            .update(publicArea)
            .digest();

    const xor = (left: Buffer, right: Buffer): Buffer =>
        Buffer.from(left.map((byte, index) => byte ^ right[index]));

    const wrap = (secret: Buffer, publicArea: Buffer): Buffer => {
        const iv = randomBytes(16);
        const masked = xor(secret, padOf(iv));

        return Buffer.concat([iv, masked, macOf(iv, masked, publicArea)]);
    };

    const unwrap = (privateArea: Buffer, publicArea: Buffer): Buffer => {
        const iv = privateArea.subarray(0, 16);
        const masked = privateArea.subarray(16, -32);

        if (
            masked.length !== 32 ||
            !macOf(iv, masked, publicArea).equals(privateArea.subarray(-32))
        ) {
            throw new Refusal(RC_INTEGRITY);
        }

        return xor(masked, padOf(iv));
    };

    const authorizationOf = (reader: TpmReader): { handle: number; isContinued: boolean } => {
        const area = new TpmReader(reader.take(reader.u32()));
        const handle = area.u32();

        area.sized();

        return { handle, isContinued: (area.take(1)[0] & SESSION_CONTINUE) !== 0 };
    };

    const create = (reader: TpmReader): TpmWriter => {
        reader.u32();
        authorizationOf(reader);

        const sensitive = new TpmReader(reader.sized());

        sensitive.sized();

        const provided = Buffer.from(sensitive.sized());
        const template = new TpmReader(reader.sized());
        const head = template.take(8);
        const policy = template.sized();
        const tail = template.take(4);
        const isOwnSecret = (head.readUInt32BE(4) & ATTRIBUTE_SENSITIVE_DATA_ORIGIN) !== 0;

        if (isOwnSecret !== (provided.length === 0)) {
            throw new Refusal(RC_ATTRIBUTES);
        }

        const secret = isOwnSecret ? randomBytes(32) : provided;
        const publicArea = new TpmWriter()
            .raw(head)
            .sized(policy)
            .raw(tail)
            .sized(sha256(secret))
            .bytes();

        return new TpmWriter().u32(0).sized(wrap(secret, publicArea)).sized(publicArea);
    };

    const load = (context: Context, reader: TpmReader): TpmWriter => {
        reader.u32();
        authorizationOf(reader);

        const privateArea = reader.sized();
        const publicArea = reader.sized();
        const secret = unwrap(privateArea, publicArea);
        const { attributes, policy } = publicAreaFields(publicArea);
        const handle = nextHandle++;

        context.objects.set(handle, {
            kind: 'hmacKey',
            secret,
            policy,
            isPasswordAllowed: (attributes & ATTRIBUTE_USER_WITH_AUTH) !== 0
        });

        return new TpmWriter().u32(handle);
    };

    const loadExternal = (context: Context, reader: TpmReader): TpmWriter => {
        reader.sized();

        const verifier = verifierOf(reader.sized());
        const handle = nextHandle++;

        context.objects.set(handle, verifier);

        return new TpmWriter().u32(handle).sized(verifier.name);
    };

    const startAuthSession = (context: Context): TpmWriter => {
        const handle = nextHandle++ - 0x7d000000;
        const session = { nonce: randomBytes(32), digest: Buffer.alloc(32) };

        context.sessions.set(handle, session);

        return new TpmWriter().u32(handle).sized(session.nonce);
    };

    const policySigned = (context: Context, reader: TpmReader): TpmWriter => {
        const verifier = context.objects.get(reader.u32());
        const session = context.sessions.get(reader.u32());

        if (verifier?.kind !== 'verifier' || !session) {
            throw new Refusal(RC_HANDLE);
        }

        const nonce = reader.sized();
        const commandHash = reader.sized();
        const policyRef = reader.sized();
        const expiration = reader.take(4);
        const isPkcs1 = reader.u16() === ALG_RSASSA;

        reader.u16();

        if (!nonce.equals(session.nonce)) {
            throw new Refusal(RC_NONCE);
        }

        if (!isPkcs1 && isPssRefused) {
            throw new Refusal(RC_SCHEME);
        }

        const signed = Buffer.concat([nonce, expiration, commandHash, policyRef]);
        const scheme = isPkcs1
            ? { key: verifier.key, padding: constants.RSA_PKCS1_PADDING }
            : {
                  key: verifier.key,
                  padding: constants.RSA_PKCS1_PSS_PADDING,
                  saltLength: constants.RSA_PSS_SALTLEN_AUTO
              };

        if (!verify('sha256', signed, scheme, reader.sized())) {
            throw new Refusal(RC_SIGNATURE);
        }

        const command = new TpmWriter().u32(CC_POLICY_SIGNED).bytes();

        session.digest = sha256(sha256(session.digest, command, verifier.name), policyRef);

        return new TpmWriter().u16(0).u16(0x8024).u32(0x40000007).u16(0);
    };

    const hmac = (context: Context, reader: TpmReader): TpmWriter => {
        const key = context.objects.get(reader.u32());
        const { handle: sessionHandle, isContinued } = authorizationOf(reader);

        if (key?.kind !== 'hmacKey') {
            throw new Refusal(RC_HANDLE);
        }

        if (sessionHandle === PASSWORD_SESSION) {
            if (!key.isPasswordAllowed) {
                throw new Refusal(RC_AUTH_UNAVAILABLE);
            }
        } else {
            const session = context.sessions.get(sessionHandle);

            if (!session?.digest.equals(key.policy)) {
                throw new Refusal(RC_POLICY_FAIL);
            }

            /* the command spends the policy; the session goes with it unless it was asked to continue, and stays when the command was refused */
            if (isContinued) {
                session.digest = Buffer.alloc(32);
            } else {
                context.sessions.delete(sessionHandle);
            }
        }

        const digest = createHmac('sha256', key.secret).update(reader.sized()).digest();

        return new TpmWriter().u32(2 + digest.length).sized(digest);
    };

    const flush = (context: Context, reader: TpmReader): TpmWriter => {
        const handle = reader.u32();

        if (!context.objects.delete(handle) && !context.sessions.delete(handle)) {
            throw new Refusal(RC_HANDLE);
        }

        return new TpmWriter();
    };

    const readPublic = (): TpmWriter => {
        if (!hasStorageRootKey) {
            throw new Refusal(RC_HANDLE);
        }

        return new TpmWriter().u16(0).u16(0).u16(0);
    };

    const answer = (context: Context, code: number, reader: TpmReader): TpmWriter => {
        switch (code) {
            case CC_CREATE:
                return create(reader);
            case CC_HMAC:
                return hmac(context, reader);
            case CC_LOAD:
                return load(context, reader);
            case CC_POLICY_SIGNED:
                return policySigned(context, reader);
            case CC_FLUSH_CONTEXT:
                return flush(context, reader);
            case CC_LOAD_EXTERNAL:
                return loadExternal(context, reader);
            case CC_READ_PUBLIC:
                return readPublic();
            case CC_START_AUTH_SESSION:
                return startAuthSession(context);
            default:
                throw new Error('submitTpmCommand: not a TPM command the store uses');
        }
    };

    const refusedByWindows = (tbsResult: number): TpmReply => ({
        tbsResult,
        response: Buffer.alloc(0)
    });

    const respond = (tag: number, code: number, body: Buffer): TpmReply => ({
        tbsResult: 0,
        response: new TpmWriter()
            .u16(tag)
            .u32(10 + body.length)
            .u32(code)
            .raw(body)
            .bytes()
    });

    const submit = (context: Context, command: Buffer): TpmReply => {
        const tag = command.readUInt16BE(0);
        const code = command.readUInt32BE(6);

        if (
            (tag !== NO_SESSIONS && tag !== SESSIONS) ||
            command.readUInt32BE(2) !== command.length
        ) {
            throw new Error('submitTpmCommand: not a TPM command the store uses');
        }

        commands.push(code);

        if (context.isClosed) {
            return refusedByWindows(TBS_E_INVALID_CONTEXT);
        }

        if (!isPresent) {
            return refusedByWindows(TBS_E_TPM_NOT_FOUND);
        }

        if (blocked.has(code)) {
            return refusedByWindows(TPM_E_COMMAND_BLOCKED);
        }

        try {
            if (retried.has(code)) {
                throw new Refusal(RC_RETRY);
            }

            const body = answer(context, code, new TpmReader(command.subarray(10)));

            return respond(tag, 0, body.bytes());
        } catch (error) {
            if (error instanceof Refusal) {
                return respond(NO_SESSIONS, error.code, Buffer.alloc(0));
            }

            throw error;
        }
    };

    return {
        commands,

        get openContextCount() {
            return [...contexts].filter(context => !context.isClosed).length;
        },

        remove: () => {
            isPresent = false;
        },

        removeStorageRootKey: () => {
            hasStorageRootKey = false;
        },

        block: commandCode => {
            blocked.add(commandCode);
        },

        refusePss: () => {
            isPssRefused = true;
        },

        answerRetry: commandCode => {
            retried.add(commandCode);
        },

        openTpm: () => {
            const context: Context = { isClosed: false, objects: new Map(), sessions: new Map() };

            contexts.add(context);

            return context as unknown as TpmContext;
        },

        submitTpmCommand: (context, command) => {
            try {
                return Promise.resolve(submit(context as unknown as Context, command));
            } catch (error) {
                return Promise.reject(error instanceof Error ? error : new Error(String(error)));
            }
        },

        closeTpm: context => {
            const closing = context as unknown as Context;

            closing.isClosed = true;
            closing.objects.clear();
            closing.sessions.clear();
        }
    };
}
