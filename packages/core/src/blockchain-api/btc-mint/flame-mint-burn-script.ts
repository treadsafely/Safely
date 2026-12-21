import { bech32m } from '@scure/base';
import { Script } from '@scure/btc-signer';

import { FlameMintInvalidPlanError } from './errors';
import { BtcNetwork } from '../../entities/blockchain';

export const FLAME_MINT_DEFAULT_DURATION_BLOCKS = 144;

// Flame ignores a burn outside these bounds, yet Bitcoin still destroys it
const MIN_DURATION_BLOCKS = 144;
const MAX_DURATION_BLOCKS = 0xffff;

// nLockTime L confirms at L+1 at the earliest
const EARLIEST_CONFIRMATION = 1;

const SELECTOR = new TextEncoder().encode('BURN');
// TODO: write the wallet's 56-byte decaf448 key once the Flame SDK has it; the zero-padded 32-byte key is a stub, its reward cannot be claimed
const REWARD_ADDRESS_SIZE = 56;
const FLAME_KEY_SIZE = 32;
const FLAME_KEY_LENGTH = 60;
const ENTRY_SIZE = SELECTOR.length + REWARD_ADDRESS_SIZE + 4 + 2;

const FLAME_KEY_PREFIXES: Record<BtcNetwork, { spend: string; view: string }> = {
    [BtcNetwork.MAINNET]: { spend: 'f', view: 'e' },
    [BtcNetwork.TESTNET]: { spend: 't', view: 'i' }
};

export type FlameMintBurnInput = {
    flameAddress: string;
    lockHeight: number;
    durationBlocks: number;
};

export type FlameMintBurnTiming = {
    // how far ahead of its start a burn must be confirmed to count from its first block
    noticeBlocks: number;
    // our slack for a late confirmation on top of it
    gapBlocks: number;
};

export function assertFlameMintDuration(blocks: number): void {
    if (!Number.isInteger(blocks) || blocks < MIN_DURATION_BLOCKS || blocks > MAX_DURATION_BLOCKS) {
        throw new FlameMintInvalidPlanError(`a burn cannot last ${blocks} blocks`);
    }
}

export interface IFlameMintBurnScriptEncoder {
    encode(input: FlameMintBurnInput): Uint8Array;
}

export class FlameMintBurnScriptEncoder implements IFlameMintBurnScriptEncoder {
    constructor(
        private readonly network: BtcNetwork,
        private readonly timing: FlameMintBurnTiming
    ) {
        for (const [name, blocks] of Object.entries(timing)) {
            if (!Number.isInteger(blocks) || blocks < 0) {
                throw new FlameMintInvalidPlanError(`${name} of a burn cannot be ${blocks}`);
            }
        }
    }

    public startHeight(lockHeight: number): number {
        const { noticeBlocks, gapBlocks } = this.timing;
        return lockHeight + EARLIEST_CONFIRMATION + gapBlocks + noticeBlocks;
    }

    public encode({ flameAddress, lockHeight, durationBlocks }: FlameMintBurnInput): Uint8Array {
        assertFlameMintDuration(durationBlocks);
        const entry = new Uint8Array(ENTRY_SIZE);
        entry.set(SELECTOR);
        entry.set(this.spendKey(flameAddress), SELECTOR.length);

        const view = new DataView(entry.buffer);
        const startOffset = SELECTOR.length + REWARD_ADDRESS_SIZE;
        view.setUint32(startOffset, this.startHeight(lockHeight), true);
        view.setUint16(startOffset + 4, durationBlocks, true);

        return Script.encode(['RETURN', entry]);
    }

    private spendKey(receivingAddress: string): Uint8Array {
        const prefixes = FLAME_KEY_PREFIXES[this.network];
        const spend = this.decodeKey(receivingAddress.slice(0, FLAME_KEY_LENGTH), prefixes.spend);
        this.decodeKey(receivingAddress.slice(FLAME_KEY_LENGTH), prefixes.view);
        return spend;
    }

    private decodeKey(text: string, prefix: string): Uint8Array {
        const decoded = bech32m.decodeUnsafe(text);
        const key = decoded?.prefix === prefix ? bech32m.fromWordsUnsafe(decoded.words) : undefined;
        if (key?.length !== FLAME_KEY_SIZE) {
            throw new FlameMintInvalidPlanError(
                `the plan's Flame address is not a ${this.network} receiving address`
            );
        }
        return key;
    }
}
