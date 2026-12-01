import { secp256k1 } from '@noble/curves/secp256k1.js';
import { Address, NETWORK, OutScript, p2wpkh, Script, Transaction } from '@scure/btc-signer';
import Big from 'big.js';
import { describe, expect, it } from 'vitest';

import type { BtcTxChainOutpoint, BtcTxChainStep } from '../../../src/blockchain-api/btc';
import {
    BtcTxChainBuilder,
    BtcTxChainInsufficientFundsError,
    BtcTxChainInvalidStepError
} from '../../../src/blockchain-api/btc';
import { BtcAssetAmount } from '../../../src/entities/asset';

const network = NETWORK;

const chainKey = new Uint8Array(32).fill(7);
const chainAddress = p2wpkh(secp256k1.getPublicKey(chainKey, true), network).address!;

function wpkhAddress(byte: number): string {
    return Address(network).encode({ type: 'wpkh', hash: new Uint8Array(20).fill(byte) });
}

const payeeAddress = wpkhAddress(0x22);

const feeRate = new Big(4);
const startHeight = 900_000;
const interval = 144;

function sats(value: bigint): BtcAssetAmount {
    return BtcAssetAmount.fromWeiAmount(value);
}

function ceilFee(vsize: number, rateNumerator: bigint, rateDenominator: bigint): bigint {
    return (BigInt(vsize) * rateNumerator + rateDenominator - 1n) / rateDenominator;
}

function dataScript(byte: number): Uint8Array {
    return Script.encode(['RETURN', new Uint8Array(40).fill(byte)]);
}

function step(index: number, overrides: Partial<BtcTxChainStep> = {}): BtcTxChainStep {
    return {
        lockTime: startHeight + interval * index,
        outputs: [
            { script: dataScript(index), amount: sats(95_000n) },
            { address: payeeAddress, amount: sats(5_000n) }
        ],
        ...overrides
    };
}

function steps(count: number): BtcTxChainStep[] {
    return Array.from({ length: count }, (_, i) => step(i));
}

function funding(value: bigint): BtcTxChainOutpoint {
    return { txid: 'c'.repeat(64), vout: 1, amount: sats(value) };
}

function signAndReparse(tx: { psbt: Transaction }): Transaction {
    const psbt = tx.psbt.clone();
    psbt.signIdx(chainKey, 0);
    psbt.finalize();
    return Transaction.fromRaw(psbt.extract(), { allowUnknownOutputs: true });
}

function fundingWithPrevTx(value: bigint): {
    outpoint: BtcTxChainOutpoint;
    prevTx: Uint8Array;
} {
    const prev = new Transaction({ allowUnknownInputs: true });
    prev.addOutputAddress(payeeAddress, 10_000n, network);
    prev.addOutputAddress(chainAddress, value, network);
    prev.addInput({
        txid: new Uint8Array(32).fill(1),
        index: 0,
        finalScriptWitness: [new Uint8Array(72), new Uint8Array(33)]
    });
    return {
        outpoint: { txid: prev.id, vout: 1, amount: sats(value) },
        prevTx: prev.toBytes(true, true)
    };
}

const RBF_SEQUENCE = 0xfffffffd;
const CHANGE_DUST = 294n;

describe('BtcTxChainBuilder', () => {
    const builder = new BtcTxChainBuilder(network, chainAddress);
    const changeScript = OutScript.encode(Address(network).decode(chainAddress)!);

    it('chains every tx to the change of the previous one', () => {
        const source = funding(10_000_000n);
        const chain = builder.build({ funding: source, steps: steps(7), feeRateSatVb: feeRate });

        expect(chain).toHaveLength(7);
        expect(chain[0].input).toBe(source);
        chain.slice(1).forEach((tx, i) => {
            expect(tx.input).toBe(chain[i].change);
            const spent = tx.psbt.getInput(0);
            expect(Buffer.from(spent.txid!).toString('hex')).toBe(chain[i].txid);
            expect(spent.index).toBe(chain[i].change.vout);
            expect(spent.witnessUtxo?.amount).toBe(chain[i].change.amount.weiAmount);
        });
    });

    it('applies each step lock time with a non-final sequence', () => {
        const chain = builder.build({
            funding: funding(10_000_000n),
            steps: steps(3),
            feeRateSatVb: feeRate
        });

        chain.forEach((tx, i) => {
            expect(tx.index).toBe(i);
            expect(tx.psbt.lockTime).toBe(step(i).lockTime);
            expect(tx.psbt.getInput(0).sequence).toBe(RBF_SEQUENCE);
        });
    });

    it('writes the step outputs in order and the change last', () => {
        const [tx] = builder.build({
            funding: funding(1_000_000n),
            steps: [step(0)],
            feeRateSatVb: feeRate
        });

        expect(tx.psbt.outputsLength).toBe(3);
        expect(tx.psbt.getOutput(0)).toMatchObject({ script: dataScript(0), amount: 95_000n });
        expect(tx.psbt.getOutputAddress(1, network)).toBe(payeeAddress);
        expect(tx.psbt.getOutput(1).amount).toBe(5_000n);
        expect(tx.psbt.getOutput(2).script).toEqual(changeScript);
        expect(tx.change.txid).toBe(tx.txid);
        expect(tx.change.vout).toBe(2);
        expect(tx.change.amount.weiAmount).toBe(1_000_000n - 100_000n - tx.networkFee.weiAmount);
        expect(tx.psbt.getOutput(2).amount).toBe(tx.change.amount.weiAmount);
    });

    it('supports steps with different outputs and lock times', () => {
        const custom = [
            step(0),
            { lockTime: 0, outputs: [{ address: payeeAddress, amount: sats(50_000n) }] },
            step(5, { outputs: [{ script: dataScript(9), amount: sats(0n) }] })
        ];
        const chain = builder.build({
            funding: funding(1_000_000n),
            steps: custom,
            feeRateSatVb: feeRate
        });
        const totalFee = chain.reduce((sum, tx) => sum + tx.networkFee.weiAmount, 0n);

        expect(chain.map(tx => tx.psbt.outputsLength)).toEqual([3, 2, 2]);
        expect(chain.map(tx => tx.psbt.lockTime)).toEqual([startHeight, 0, startHeight + 720]);
        expect(chain[2].change.amount.weiAmount).toBe(1_000_000n - 100_000n - 50_000n - totalFee);
    });

    it('rounds the network fee up and never undershoots the signed vsize', () => {
        const [tx] = builder.build({
            funding: funding(1_000_000n),
            steps: [step(0)],
            feeRateSatVb: new Big('1.5')
        });

        const signedFee = ceilFee(signAndReparse(tx).vsize, 3n, 2n);
        expect(tx.networkFee.weiAmount).toBeGreaterThanOrEqual(signedFee);
        expect(tx.networkFee.weiAmount - signedFee).toBeLessThanOrEqual(1n);
    });

    it('keeps txids stable through signing', () => {
        const chain = builder.build({
            funding: funding(1_000_000n),
            steps: steps(3),
            feeRateSatVb: feeRate
        });

        chain.forEach(tx => expect(signAndReparse(tx).id).toBe(tx.txid));
    });

    describe('previous transactions for signers that need them', () => {
        const { outpoint, prevTx } = fundingWithPrevTx(1_000_000n);
        const chain = builder.build({
            funding: outpoint,
            fundingPrevTx: prevTx,
            steps: steps(3),
            feeRateSatVb: feeRate
        });

        it('attaches the full parent tx to every step', () => {
            chain.forEach(tx => {
                const spent = tx.psbt.getInput(0);
                expect(spent.nonWitnessUtxo).toBeDefined();
                expect(spent.nonWitnessUtxo!.outputs[spent.index!].amount).toBe(
                    tx.input.amount.weiAmount
                );
            });
        });

        it('still signs with the same txids', () => {
            chain.forEach(tx => expect(signAndReparse(tx).id).toBe(tx.txid));
        });

        it('leaves inputs without a full previous tx when none is given', () => {
            const [tx] = builder.build({
                funding: outpoint,
                steps: [step(0)],
                feeRateSatVb: feeRate
            });
            expect(tx.psbt.getInput(0).nonWitnessUtxo).toBeUndefined();
        });

        it('rejects a funding tx that does not create the funding outpoint', () => {
            expect(() =>
                builder.build({
                    funding: { ...outpoint, amount: sats(999_999n) },
                    fundingPrevTx: prevTx,
                    steps: [step(0)],
                    feeRateSatVb: feeRate
                })
            ).toThrow('amount mismatch');
        });
    });

    describe('funding', () => {
        it('builds with exactly the required funding and leaves a dust-safe change', () => {
            const required = builder.requiredFunding(steps(5), feeRate);
            const chain = builder.build({
                funding: funding(required.weiAmount),
                steps: steps(5),
                feeRateSatVb: feeRate
            });

            expect(chain.at(-1)!.change.amount.weiAmount).toBe(CHANGE_DUST);
        });

        it('throws with both amounts when the funding is one sat short', () => {
            const required = builder.requiredFunding(steps(5), feeRate);

            try {
                builder.build({
                    funding: funding(required.weiAmount - 1n),
                    steps: steps(5),
                    feeRateSatVb: feeRate
                });
            } catch (e) {
                expect(e).toBeInstanceOf(BtcTxChainInsufficientFundsError);
                const error = e as BtcTxChainInsufficientFundsError;
                expect(error.required.eq(required)).toBe(true);
                expect(error.available.weiAmount).toBe(required.weiAmount - 1n);
                return;
            }
            throw new Error('build unexpectedly succeeded');
        });

        it('reports how many repeats of a step the funding covers', () => {
            const repeated = Array.from({ length: 5 }, () => step(0));
            const required = builder.requiredFunding(repeated, feeRate);

            expect(builder.maxRepeats(required, step(0), feeRate)).toBe(5);
            expect(builder.maxRepeats(sats(required.weiAmount - 1n), step(0), feeRate)).toBe(4);
            expect(builder.maxRepeats(sats(CHANGE_DUST), step(0), feeRate)).toBe(0);
            expect(builder.maxRepeats(sats(0n), step(0), feeRate)).toBe(0);
        });

        it('rejects counting repeats of a step that costs nothing', () => {
            const free = step(0, { outputs: [{ script: dataScript(0), amount: sats(0n) }] });

            expect(() => builder.maxRepeats(sats(1_000_000n), free, new Big(0))).toThrow(
                BtcTxChainInvalidStepError
            );
        });
    });

    describe('invalid steps', () => {
        it.each([
            ['no steps', []],
            ['a step without outputs', [step(0, { outputs: [] })]],
            ['a negative lock time', [step(0, { lockTime: -1 })]],
            ['a fractional lock time', [step(0, { lockTime: 1.5 })]],
            ['a lock time over u32', [step(0, { lockTime: 0x1_0000_0000 })]],
            [
                'a dust address output',
                [step(0, { outputs: [{ address: payeeAddress, amount: sats(293n) }] })]
            ],
            [
                'a non-standard script output',
                [step(0, { outputs: [{ script: new Uint8Array([0x51]), amount: sats(1_000n) }] })]
            ],
            [
                'an invalid address',
                [step(0, { outputs: [{ address: 'bc1qnope', amount: sats(1_000n) }] })]
            ],
            [
                'a dust standard script output',
                [
                    step(0, {
                        outputs: [
                            {
                                script: OutScript.encode(Address(network).decode(payeeAddress)!),
                                amount: sats(293n)
                            }
                        ]
                    })
                ]
            ],
            [
                'two OP_RETURN outputs',
                [
                    step(0, {
                        outputs: [
                            { script: dataScript(1), amount: sats(0n) },
                            { script: dataScript(2), amount: sats(0n) }
                        ]
                    })
                ]
            ],
            [
                'an OP_RETURN over the standard size',
                [
                    step(0, {
                        outputs: [
                            {
                                script: Script.encode(['RETURN', new Uint8Array(81)]),
                                amount: sats(0n)
                            }
                        ]
                    })
                ]
            ],
            [
                'an OP_RETURN with a non-push opcode',
                [
                    step(0, {
                        outputs: [{ script: new Uint8Array([0x6a, 0xac]), amount: sats(0n) }]
                    })
                ]
            ]
        ])('rejects %s', (_, invalid) => {
            expect(() =>
                builder.build({
                    funding: funding(10_000_000n),
                    steps: invalid,
                    feeRateSatVb: feeRate
                })
            ).toThrow(BtcTxChainInvalidStepError);
        });

        it('accepts a standard output type given as a raw script', () => {
            const script = OutScript.encode(Address(network).decode(payeeAddress)!);
            const [tx] = builder.build({
                funding: funding(10_000_000n),
                steps: [{ lockTime: startHeight, outputs: [{ script, amount: sats(5_000n) }] }],
                feeRateSatVb: feeRate
            });
            expect(tx.psbt.getOutputAddress(0, network)).toBe(payeeAddress);
        });

        it('accepts an OP_RETURN of the standard maximum size', () => {
            const script = Script.encode(['RETURN', new Uint8Array(80)]);
            const [tx] = builder.build({
                funding: funding(10_000_000n),
                steps: [{ lockTime: startHeight, outputs: [{ script, amount: sats(0n) }] }],
                feeRateSatVb: feeRate
            });
            expect(tx.psbt.getOutput(0).script).toEqual(script);
        });

        it('builds address-only steps', () => {
            const [tx] = builder.build({
                funding: funding(10_000_000n),
                steps: [
                    {
                        lockTime: startHeight,
                        outputs: [{ address: payeeAddress, amount: sats(5_000n) }]
                    }
                ],
                feeRateSatVb: feeRate
            });
            expect(tx.psbt.outputsLength).toBe(2);
        });

        it('rejects a non-P2WPKH change address', () => {
            const legacy = Address(network).encode({ type: 'pkh', hash: new Uint8Array(20) });
            expect(() => new BtcTxChainBuilder(network, legacy)).toThrow('P2WPKH');
        });
    });
});
