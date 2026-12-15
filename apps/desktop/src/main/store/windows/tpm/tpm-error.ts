// TPM 2.0 Library, Part 2, "TPM_RC": the reason alone, without the handle, session or parameter it blames
export const TPM_REASON = {
    attributes: 0x082,
    handle: 0x08b,
    signature: 0x09b,
    policyFail: 0x09d,
    integrity: 0x09f
} as const;

// Windows refused to pass the command on, or has no TPM 2.0 to pass it to
const TPM_E_COMMAND_BLOCKED = 0x80280400;
const TBS_E_TPM_NOT_FOUND = 0x8028400f;

const FORMAT_ONE = 0x080;
const WARNING = 0x900;
const FORMAT_ONE_REASON = 0x0bf;

export class TpmError extends Error {
    constructor(
        public readonly command: string,
        public readonly code: number
    ) {
        super(`${command} was refused with 0x${code.toString(16).padStart(8, '0')}`);
        this.name = 'TpmError';
    }

    public get isUnavailable(): boolean {
        return this.code === TPM_E_COMMAND_BLOCKED || this.code === TBS_E_TPM_NOT_FOUND;
    }

    // a warning of the TPM — retry, testing, out of room: it says nothing about the command it answered
    public get isTransient(): boolean {
        return (
            this.code <= 0xfff &&
            (this.code & FORMAT_ONE) === 0 &&
            (this.code & WARNING) === WARNING
        );
    }

    public is(reason: number): boolean {
        const isFormatOne = this.code <= 0xfff && (this.code & FORMAT_ONE) !== 0;

        return (isFormatOne ? this.code & FORMAT_ONE_REASON : this.code) === reason;
    }
}
