import { FlameMintBurnFormatUnspecifiedError } from './errors';

export type FlameMintBurnInput = {
    delegationKey: Uint8Array;
    flameAddress: string;
    lockHeight: number;
};

export interface IFlameMintBurnScriptEncoder {
    encode(input: FlameMintBurnInput): Uint8Array;
}

// TODO: encode the burn OP_RETURN once the Flame protocol specifies its payload (FLAME_MINT_PLAN question 1)
export class UnspecifiedFlameMintBurnScriptEncoder implements IFlameMintBurnScriptEncoder {
    public encode(): never {
        throw new FlameMintBurnFormatUnspecifiedError(
            'the Flame protocol has not specified the burn output format yet'
        );
    }
}
