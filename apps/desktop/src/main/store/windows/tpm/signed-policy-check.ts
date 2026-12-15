import { constants, generateKeyPair, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { promisify } from 'node:util';

import { PASSWORD_SESSION } from './tpm-commands';
import type { TpmCommands, TpmObject } from './tpm-commands';
import { TpmDataKey } from './tpm-data-key';
import type { SignBytes } from './tpm-data-key';
import { TpmError } from './tpm-error';

const LABEL = Buffer.from('safely-desktop-tpm-policy-check');
const NONCE_LENGTH = 32;
const PSS_SALT_LENGTH = 32;

type Padding = typeof constants.RSA_PKCS1_PADDING;

export type TpmPolicyCheck = { isSupported: true } | { isSupported: false; reason: string };

const unsupported = (reason: string): TpmPolicyCheck => ({ isSupported: false, reason });

const softwareSignerOf = (
    privateKey: KeyObject,
    publicKey: KeyObject,
    padding: Padding
): SignBytes => {
    return bytes =>
        Promise.resolve({
            status: 'signed',
            signature: sign('sha256', bytes, {
                key: privateKey,
                padding,
                saltLength: PSS_SALT_LENGTH
            }),
            publicKey: publicKey.export({ format: 'der', type: 'spki' })
        });
};

async function isRefused(attempt: () => Promise<Buffer>): Promise<boolean> {
    try {
        (await attempt()).fill(0);

        return false;
    } catch (error) {
        if (error instanceof TpmError && !error.isUnavailable && !error.isTransient) {
            return true;
        }

        throw error;
    }
}

async function isOpenWithoutSignature(commands: TpmCommands, object: TpmObject): Promise<boolean> {
    const handle = await commands.load(object);
    const session = await commands.startPolicySession(Buffer.alloc(NONCE_LENGTH));

    const isPasswordRefused = await isRefused(() => commands.hmac(handle, PASSWORD_SESSION, LABEL));
    const isBareSessionRefused = await isRefused(() =>
        commands.hmac(handle, session.handle, LABEL)
    );

    await commands.flush(handle);

    /* the TPM flushes a policy session with the command it authorised, and keeps it when that command was refused */
    if (isBareSessionRefused) {
        await commands.flush(session.handle);
    }

    return !isPasswordRefused || !isBareSessionRefused;
}

// run with a throwaway software key before a store is created: a TPM that would not accept the scheme Hello signs in — today's or the one Windows may move to — must refuse the store at its creation, never at a later opening
export async function checkSignedPolicy(commands: TpmCommands): Promise<TpmPolicyCheck> {
    const { privateKey, publicKey } = await promisify(generateKeyPair)('rsa', {
        modulusLength: 2048
    });
    const dataKey = new TpmDataKey(commands, LABEL);

    try {
        const created = await dataKey.create(
            softwareSignerOf(privateKey, publicKey, constants.RSA_PKCS1_PADDING)
        );

        if (created.status !== 'created') {
            return unsupported(`a key under an RSASSA signature was ${created.status}`);
        }

        const opened = await dataKey.open(
            created.object,
            softwareSignerOf(privateKey, publicKey, constants.RSA_PKCS1_PSS_PADDING)
        );

        if (opened.status !== 'opened') {
            return unsupported(`the key was ${opened.status} under an RSAPSS signature`);
        }

        const isSameKey = opened.key.equals(created.key);

        created.key.fill(0);
        opened.key.fill(0);

        if (!isSameKey) {
            return unsupported('the two signature schemes opened different keys');
        }

        return (await isOpenWithoutSignature(commands, created.object))
            ? unsupported('the key opened without a signature')
            : { isSupported: true };
    } catch (error) {
        if (error instanceof TpmError && !error.isTransient) {
            return unsupported(error.message);
        }

        throw error;
    }
}
