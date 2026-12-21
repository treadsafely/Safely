import { Address, NETWORK, OutScript, TEST_NETWORK } from '@scure/btc-signer';
import { describe, expect, it } from 'vitest';

import { BtcAddress } from '../../../src/blockchain-api/btc/btc-address';

describe('BtcAddress', () => {
    describe('normalize()', () => {
        it('lowers the case of a bech32 address', () => {
            const address = 'bc1qcleg3jtmvlar6cgm24vpq6n8ew3d0hame0av83';
            expect(BtcAddress.normalize(address.toUpperCase())).toBe(address);
            expect(BtcAddress.normalize(address)).toBe(address);
        });

        it('keeps a base58 address, whose case matters', () => {
            const address = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
            expect(BtcAddress.normalize(address)).toBe(address);
            expect(BtcAddress.normalize(address.toLowerCase())).toBeNull();
        });

        // BIP-350 test vectors, witness versions 16 and 2
        it.each(['BC1SW50QGDZ25J', 'bc1zw508d6qejxtdg4y5r3zarvaryvaxxpcs', 'x', ''])(
            'returns null for %j',
            address => {
                expect(BtcAddress.normalize(address)).toBeNull();
            }
        );
    });

    describe('type()', () => {
        it('classifies mainnet bech32 P2WPKH (bc1q…)', () => {
            const address = 'bc1qcleg3jtmvlar6cgm24vpq6n8ew3d0hame0av83';
            expect(BtcAddress.type(address)).toBe('P2WPKH');
        });

        it('classifies testnet bech32 P2WPKH (tb1q…)', () => {
            expect(BtcAddress.type('tb1q4tvt7x6veyr96kj3deph5av03czytyw5ssalr6')).toBe('P2WPKH');
        });

        it('classifies P2PKH (1…)', () => {
            expect(BtcAddress.type('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa')).toBe('P2PKH');
        });

        it('classifies P2SH (3…)', () => {
            expect(BtcAddress.type('3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy')).toBe('P2SH');
        });

        it('classifies P2TR (bc1p…)', () => {
            expect(
                BtcAddress.type('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr')
            ).toBe('P2TR');
        });

        it('classifies bech32 P2WSH (bc1q… with a 32-byte program)', () => {
            const address = Address(NETWORK).encode({ type: 'wsh', hash: new Uint8Array(32) });
            expect(address.length).toBe(62);
            expect(BtcAddress.type(address)).toBe('P2WSH');
        });

        it('classifies testnet legacy addresses', () => {
            const hash = new Uint8Array(20).fill(3);

            expect(BtcAddress.type(Address(TEST_NETWORK).encode({ type: 'pkh', hash }))).toBe(
                'P2PKH'
            );
            expect(BtcAddress.type(Address(TEST_NETWORK).encode({ type: 'sh', hash }))).toBe(
                'P2SH'
            );
        });

        it('classifies uppercase bech32', () => {
            expect(BtcAddress.type('BC1QCLEG3JTMVLAR6CGM24VPQ6N8EW3D0HAME0AV83')).toBe('P2WPKH');
        });

        it('throws on unknown prefix', () => {
            expect(() => BtcAddress.type('zzz')).toThrow();
        });

        it('throws on a future witness version', () => {
            expect(() => BtcAddress.type('bc1zw508d6qejxtdg4y5r3zarvaryvaxxpcs')).toThrow();
        });
    });

    describe('scriptType()', () => {
        it('classifies a standard scriptPubKey', () => {
            const script = OutScript.encode({ type: 'wsh', hash: new Uint8Array(32) });

            expect(BtcAddress.scriptType(script)).toBe('P2WSH');
        });

        it('returns undefined for a non-address script', () => {
            expect(BtcAddress.scriptType(new Uint8Array([0x6a, 0x01, 0x00]))).toBeUndefined();
            expect(BtcAddress.scriptType(new Uint8Array([0x51]))).toBeUndefined();
        });
    });

    describe('isSegWit()', () => {
        it('returns true for P2WPKH', () => {
            expect(BtcAddress.isSegWit('bc1qcleg3jtmvlar6cgm24vpq6n8ew3d0hame0av83')).toBe(true);
        });

        it('returns false for P2PKH', () => {
            expect(BtcAddress.isSegWit('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa')).toBe(false);
        });

        it('returns true for P2TR', () => {
            expect(
                BtcAddress.isSegWit(
                    'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr'
                )
            ).toBe(true);
        });
    });

    describe('isLegacy()', () => {
        it('returns true for P2PKH', () => {
            expect(BtcAddress.isLegacy('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa')).toBe(true);
        });

        it('returns true for P2SH', () => {
            expect(BtcAddress.isLegacy('3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy')).toBe(true);
        });

        it('returns false for SegWit', () => {
            expect(BtcAddress.isLegacy('bc1qcleg3jtmvlar6cgm24vpq6n8ew3d0hame0av83')).toBe(false);
        });
    });

    describe('validate()', () => {
        it('accepts a valid mainnet P2WPKH address', () => {
            expect(BtcAddress.validate('bc1qcleg3jtmvlar6cgm24vpq6n8ew3d0hame0av83')).toBe(true);
        });

        it('rejects garbage', () => {
            expect(BtcAddress.validate('not-an-address')).toBe(false);
            expect(BtcAddress.validate('')).toBe(false);
        });
    });

    describe('dustLimit()', () => {
        it.each([
            ['P2WPKH', 'bc1qcleg3jtmvlar6cgm24vpq6n8ew3d0hame0av83', 294n],
            ['P2PKH', Address(NETWORK).encode({ type: 'pkh', hash: new Uint8Array(20) }), 546n],
            ['P2SH', Address(NETWORK).encode({ type: 'sh', hash: new Uint8Array(20) }), 540n],
            ['P2WSH', Address(NETWORK).encode({ type: 'wsh', hash: new Uint8Array(32) }), 330n],
            [
                'P2TR',
                Address(NETWORK).encode({ type: 'tr', pubkey: new Uint8Array(32).fill(2) }),
                330n
            ]
        ])('returns the relay dust threshold for %s', (_, address, dust) => {
            expect(BtcAddress.dustLimit(address).weiAmount).toBe(dust);
        });
    });
});
