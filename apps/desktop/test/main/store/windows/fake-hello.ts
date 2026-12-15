import { constants, generateKeyPairSync, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

import type {
    HelloCredentialMode,
    HelloKeyBacking,
    HelloSignResult,
    ProcessProtection,
    WindowsHello
} from '../../../../src/main/plugins/windows-security';

export type FakeHelloAnswer = Exclude<HelloSignResult['status'], 'signed'>;

type KeyPair = { privateKey: KeyObject; publicKey: KeyObject };

export interface FakeHello extends WindowsHello, ProcessProtection {
    readonly credentials: Set<string>;
    readonly signCalls: Array<{ credentialName: string; mode: HelloCredentialMode }>;
    readonly protectedProcesses: Array<number | null>;
    failProtection(): void;
    answerWith(answer: FakeHelloAnswer | null): void;
    setSupported(isSupported: boolean): void;
    setKeyBacking(keyBacking: HelloKeyBacking): void;
    signWithPss(): void;
    rotateKey(): void;
}

// shared by every fake of the run: a pair per credential of every test would cost more than the tests
const KEY_PAIRS: KeyPair[] = [];

function keyPairAt(index: number): KeyPair {
    KEY_PAIRS[index] ??= generateKeyPairSync('rsa', { modulusLength: 2048 });

    return KEY_PAIRS[index];
}

// real RSASSA-PKCS1-v1_5 signatures: one key per credential and generation
export function createFakeHello(): FakeHello {
    const credentials = new Set<string>();
    const signCalls: FakeHello['signCalls'] = [];
    const protectedProcesses: FakeHello['protectedProcesses'] = [];
    let isProtectionFailing = false;

    let answer: FakeHelloAnswer | null = null;
    let isSupported = true;
    let keyGeneration = 0;
    let keyBacking: HelloKeyBacking = 'hardware';
    let padding: number = constants.RSA_PKCS1_PADDING;
    const keyPairs = new Map<string, KeyPair>();

    const keyPairOf = (credentialName: string): KeyPair => {
        const id = `${credentialName}:${keyGeneration}`;
        const keyPair = keyPairs.get(id) ?? keyPairAt(keyPairs.size);

        keyPairs.set(id, keyPair);

        return keyPair;
    };

    return {
        credentials,
        signCalls,
        protectedProcesses,

        failProtection: () => {
            isProtectionFailing = true;
        },

        protectProcess: processId => {
            if (isProtectionFailing) {
                throw new Error('protectProcess failed with error 5');
            }

            protectedProcesses.push(processId);
        },

        answerWith: next => {
            answer = next;
        },

        setSupported: value => {
            isSupported = value;
        },

        setKeyBacking: value => {
            keyBacking = value;
        },

        signWithPss: () => {
            padding = constants.RSA_PKCS1_PSS_PADDING;
        },

        rotateKey: () => {
            keyGeneration += 1;
        },

        isSupported: () => Promise.resolve(isSupported),

        /* a create leaves the credential behind before the scripted answer applies, as the platform does */
        sign: (credentialName, mode, challenge) => {
            signCalls.push({ credentialName, mode });

            if (mode === 'open' && !credentials.has(credentialName)) {
                return Promise.resolve({ status: 'notFound' });
            }

            if (mode === 'create' && credentials.has(credentialName)) {
                return Promise.resolve({ status: 'failed' });
            }

            credentials.add(credentialName);

            if (answer !== null) {
                return Promise.resolve({ status: answer });
            }

            const { privateKey, publicKey } = keyPairOf(credentialName);

            return Promise.resolve({
                status: 'signed',
                signature: sign('sha256', challenge, { key: privateKey, padding }),
                publicKey: publicKey.export({ format: 'der', type: 'spki' })
            });
        },

        readKeyBacking: () => Promise.resolve(keyBacking),

        verifyPresence: () => Promise.resolve(true),

        deleteCredential: credentialName => {
            credentials.delete(credentialName);

            return Promise.resolve();
        }
    };
}
