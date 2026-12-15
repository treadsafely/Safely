import { TpmReader, TpmWriter } from './tpm-wire';

const ALG_HMAC = 0x0005;
const ALG_KEYEDHASH = 0x0008;
const ALG_SHA256 = 0x000b;

/* fixedTPM | fixedParent | sensitiveDataOrigin | adminWithPolicy | noDA | sign, userWithAuth clear: the secret is this TPM's own, and the policy alone lets it be used */
const ATTRIBUTES = 0x000404b2;

const DIGEST_LENGTH = 32;

// an HMAC key the TPM generates for itself; the data key of a scope is what it answers for the scope's label
export const derivationKeyTemplate = (policy: Buffer): Buffer =>
    new TpmWriter()
        .u16(ALG_KEYEDHASH)
        .u16(ALG_SHA256)
        .u32(ATTRIBUTES)
        .sized(policy)
        .u16(ALG_HMAC)
        .u16(ALG_SHA256)
        .u16(0)
        .bytes();

// null unless every field but the policy and the TPM's own public id is the template's: a swapped object answers a key its maker knows
export function policyOfDerivationKey(publicArea: Buffer): Buffer | null {
    try {
        const reader = new TpmReader(publicArea);
        const type = reader.u16();
        const nameAlg = reader.u16();
        const attributes = reader.u32();
        const policy = reader.sized();
        const scheme = reader.u16();
        const hashAlg = reader.u16();
        const publicId = reader.sized();

        const isTemplate =
            type === ALG_KEYEDHASH &&
            nameAlg === ALG_SHA256 &&
            attributes === ATTRIBUTES &&
            scheme === ALG_HMAC &&
            hashAlg === ALG_SHA256 &&
            policy.length === DIGEST_LENGTH &&
            publicId.length === DIGEST_LENGTH &&
            reader.isAtEnd;

        return isTemplate ? Buffer.from(policy) : null;
    } catch {
        return null;
    }
}
