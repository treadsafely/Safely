import { bech32, bech32m } from '@scure/base';
import { describe, expect, it } from 'vitest';

import {
    FlameMintBurnScriptEncoder,
    FlameMintInvalidPlanError
} from '../../../src/blockchain-api/btc-mint';
import { BtcNetwork } from '../../../src/entities/blockchain';

const SPEND_KEY = new Uint8Array(56).fill(0x11);
const VIEW_KEY = new Uint8Array(56).fill(0x22);

const encodeKey = (prefix: string, key: Uint8Array, codec = bech32m) =>
    codec.encode(prefix, codec.toWords(key), 1000);

const MAINNET_ADDRESS = encodeKey('f', SPEND_KEY) + encodeKey('e', VIEW_KEY);
const TESTNET_ADDRESS = encodeKey('t', SPEND_KEY) + encodeKey('i', VIEW_KEY);

const hexOf = (script: Uint8Array) => Buffer.from(script).toString('hex');

// OP_RETURN, push 66, "BURN", the 56-byte spend key, then start as u32 LE and duration as u16 LE
const burnScript = (startLe: string, durationLe = '9000') =>
    '6a42' + '4255524e' + '11'.repeat(56) + startLe + durationLe;

const TIMING = { noticeBlocks: 6, gapBlocks: 10 };

describe('FlameMintBurnScriptEncoder', () => {
    it('encodes the BURN entry the mint service checks', () => {
        const encoder = new FlameMintBurnScriptEncoder(BtcNetwork.MAINNET, {
            ...TIMING,
            gapBlocks: 0
        });

        const script = encoder.encode({
            flameAddress: MAINNET_ADDRESS,
            lockHeight: 900_000,
            durationBlocks: 144
        });

        // 900_007 = 0x0dbba7
        expect(hexOf(script)).toBe(burnScript('a7bb0d00'));
    });

    it('moves the start by the gap', () => {
        const encoder = new FlameMintBurnScriptEncoder(BtcNetwork.TESTNET, TIMING);

        const script = encoder.encode({
            flameAddress: TESTNET_ADDRESS,
            lockHeight: 1_000,
            durationBlocks: 144
        });

        expect(encoder.startHeight(1_000)).toBe(1_017);
        // 1_017 = 0x03f9
        expect(hexOf(script)).toBe(burnScript('f9030000'));
    });

    it('moves the start by the notice', () => {
        const encoder = new FlameMintBurnScriptEncoder(BtcNetwork.TESTNET, {
            ...TIMING,
            noticeBlocks: 3
        });

        expect(encoder.startHeight(1_000)).toBe(1_014);
    });

    it('writes the duration it is given', () => {
        const encoder = new FlameMintBurnScriptEncoder(BtcNetwork.TESTNET, TIMING);

        const script = encoder.encode({
            flameAddress: TESTNET_ADDRESS,
            lockHeight: 1_000,
            durationBlocks: 1_008
        });

        // 1_008 = 0x03f0
        expect(hexOf(script)).toBe(burnScript('f9030000', 'f003'));
    });

    it.each([143, 65_536, 144.5, Number.NaN])('refuses a duration of %s blocks', durationBlocks => {
        const encoder = new FlameMintBurnScriptEncoder(BtcNetwork.TESTNET, TIMING);

        expect(() =>
            encoder.encode({ flameAddress: TESTNET_ADDRESS, lockHeight: 1_000, durationBlocks })
        ).toThrow(FlameMintInvalidPlanError);
    });

    it.each([
        ['an address of another network', TESTNET_ADDRESS],
        ['a tracking address', encodeKey('f', SPEND_KEY)],
        ['swapped keys', encodeKey('e', VIEW_KEY) + encodeKey('f', SPEND_KEY)],
        ['a broken checksum', MAINNET_ADDRESS.slice(0, -1) + '!'],
        [
            'bech32 instead of bech32m',
            encodeKey('f', SPEND_KEY, bech32) + encodeKey('e', VIEW_KEY, bech32)
        ],
        ['a short key', encodeKey('f', SPEND_KEY.slice(1)) + encodeKey('e', VIEW_KEY)],
        [
            'a 32-byte key of the old curve',
            encodeKey('f', SPEND_KEY.slice(0, 32)) + encodeKey('e', VIEW_KEY.slice(0, 32))
        ]
    ])('refuses %s', (_, flameAddress) => {
        const encoder = new FlameMintBurnScriptEncoder(BtcNetwork.MAINNET, TIMING);

        expect(() =>
            encoder.encode({ flameAddress, lockHeight: 1_000, durationBlocks: 144 })
        ).toThrow(FlameMintInvalidPlanError);
    });

    it.each([
        { gapBlocks: -1 },
        { gapBlocks: 1.5 },
        { noticeBlocks: -1 },
        { noticeBlocks: Number.NaN }
    ])('refuses %o', timing => {
        expect(
            () => new FlameMintBurnScriptEncoder(BtcNetwork.MAINNET, { ...TIMING, ...timing })
        ).toThrow(FlameMintInvalidPlanError);
    });
});
