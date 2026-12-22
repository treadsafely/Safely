import { bech32m } from '@scure/base';
import { HDKey } from '@scure/bip32';
import { Address, NETWORK, OutScript, Script, Transaction } from '@scure/btc-signer';
import Big from 'big.js';
import { describe, expect, it } from 'vitest';

import type { BtcApiUtxo } from '../../../src/api/btc';
import { BtcXpub } from '../../../src/blockchain-api/btc/btc-xpub';
import type {
    FlameMintBurnInput,
    FlameMintCommitmentSpec,
    IFlameMintBurnScriptEncoder
} from '../../../src/blockchain-api/btc-mint';
import {
    FLAME_MINT_BURN_TX_VBYTES,
    FLAME_MINT_RESERVE_CHAIN,
    FlameMintBurnScriptEncoder,
    FlameMintCommitmentBuilder,
    FlameMintInsufficientFundsError,
    FlameMintInvalidPlanError,
    FlameMintNothingToRefundError,
    FlameMintUnsupportedWalletError,
    flameMintNodeOutput
} from '../../../src/blockchain-api/btc-mint';
import type { IBtcSigningResource, SignableBtcWallet } from '../../../src/entities';
import { BtcAssetAmount } from '../../../src/entities/asset';
import { BtcNetwork, BtcWalletType } from '../../../src/entities/blockchain';
import type { MintNode } from '../../../src/entities/flame-mint';
import { BtcKeypairSigner } from '../../../src/entities/signer/btc/btc-keypair-signer';

const SEED = new Uint8Array(64).fill(9);
const account = () => HDKey.fromMasterSeed(SEED).derive("m/84'/0'/0'");
const xpub = account().publicExtendedKey;
const walletAddress = BtcXpub.deriveAddress(xpub, BtcNetwork.MAINNET, BtcWalletType.NATIVE_SEGWIT);
const nodeAddress = BtcXpub.deriveAddressAt(xpub, BtcNetwork.MAINNET, BtcWalletType.NATIVE_SEGWIT, {
    change: 0,
    addressIndex: 5
});

const signer = new BtcKeypairSigner({ getPortfolioDerivation: () => Promise.resolve(account()) });
const signing: IBtcSigningResource = {
    sign: tx => signer.sign(tx),
    [Symbol.dispose]: () => undefined
};

function wallet(overrides: Partial<SignableBtcWallet> = {}): SignableBtcWallet {
    return {
        type: BtcWalletType.NATIVE_SEGWIT,
        address: walletAddress,
        network: BtcNetwork.MAINNET,
        xpub,
        isPrevTxsRequired: false,
        sign: tx => signer.sign(tx),
        unlockSigning: () => signer.unlock(),
        ...overrides
    } as SignableBtcWallet;
}

const BURN_ENTRY_SIZE = 66;

class RecordingEncoder implements IFlameMintBurnScriptEncoder {
    public readonly inputs: FlameMintBurnInput[] = [];

    public encode(input: FlameMintBurnInput): Uint8Array {
        this.inputs.push(input);
        return Script.encode(['RETURN', new Uint8Array(BURN_ENTRY_SIZE)]);
    }
}

const sats = (value: bigint) => BtcAssetAmount.fromWeiAmount(value);

const walletUtxo = (value: bigint): BtcApiUtxo => ({
    txid: 'cd'.repeat(32),
    vout: 0,
    value: value.toString(),
    confirmations: 1,
    address: walletAddress,
    path: "m/84'/0'/0'/0/0"
});

const changeUtxo = (value: bigint): BtcApiUtxo => ({
    txid: 'ef'.repeat(32),
    vout: 3,
    value: value.toString(),
    confirmations: 1,
    address: BtcXpub.deriveAddressAt(xpub, BtcNetwork.MAINNET, BtcWalletType.NATIVE_SEGWIT, {
        change: 1,
        addressIndex: 0
    }),
    path: "m/84'/0'/0'/1/0"
});

const reserveUtxo = (value: bigint, txid = 'ab'.repeat(32), vout = 1): BtcApiUtxo => ({
    txid,
    vout,
    value: value.toString(),
    confirmations: 1
});

const parse = (tx: { rawTx: string }) =>
    Transaction.fromRaw(Buffer.from(tx.rawTx, 'hex'), { allowUnknownOutputs: true });

const inputOf = (tx: Transaction) => {
    const input = tx.getInput(0);
    return { txid: Buffer.from(input.txid!).toString('hex'), index: input.index };
};

function outputScript(address: string): Uint8Array {
    const decoded = Address(NETWORK).decode(address);
    if (!decoded) throw new Error(`cannot decode ${address}`);
    return OutScript.encode(decoded);
}

const outputsTotal = (tx: Transaction) =>
    Array.from({ length: tx.outputsLength }, (_, index) => tx.getOutput(index).amount!).reduce(
        (sum, amount) => sum + amount,
        0n
    );

// every input of the chain is either a funding utxo or an output of an earlier transaction in it
function paidFeeRates(
    txs: Transaction[],
    walletUtxos: { txid: string; vout: number; value: string | bigint }[]
): number[] {
    const known = new Map(
        walletUtxos.map(utxo => [`${utxo.txid}:${utxo.vout}`, BigInt(utxo.value)])
    );
    txs.forEach(tx => {
        for (let index = 0; index < tx.outputsLength; index++) {
            known.set(`${tx.id}:${index}`, tx.getOutput(index).amount!);
        }
    });
    return txs.map(tx => {
        let inputs = 0n;
        for (let index = 0; index < tx.inputsLength; index++) {
            const input = tx.getInput(index);
            inputs += known.get(`${Buffer.from(input.txid!).toString('hex')}:${input.index}`)!;
        }
        return Number(inputs - outputsTotal(tx)) / tx.vsize;
    });
}

const node: MintNode = {
    name: 'Node',
    btcAddress: nodeAddress,
    flameWallets: ['flame-1'],
    network: BtcNetwork.MAINNET,
    createdAt: 1,
    isArchived: false
};

function spec(overrides: Partial<FlameMintCommitmentSpec> = {}): FlameMintCommitmentSpec {
    return {
        plan: {
            nodeBtcAddress: nodeAddress,
            flameAddress: 'flame-1',
            burnPerPeriod: sats(100_000n),
            durationBlocks: 144
        },
        node,
        startHeight: 900_000,
        feeRates: { burnTxSatVb: new Big(5), nodeOutputSatVb: new Big(5) },
        ...overrides
    };
}

describe('FlameMintCommitmentBuilder', () => {
    it('derives the reserve on a chain the wallet scan does not cover', () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        expect(FLAME_MINT_RESERVE_CHAIN).toBe(2);
        expect(builder.reserveAddress).toBe(
            BtcXpub.deriveAddressAt(xpub, BtcNetwork.MAINNET, BtcWalletType.NATIVE_SEGWIT, {
                change: 2,
                addressIndex: 0
            })
        );
    });

    it('refuses a wallet that needs previous transactions to sign', () => {
        expect(
            () =>
                new FlameMintCommitmentBuilder(
                    wallet({ isPrevTxsRequired: true }),
                    new RecordingEncoder()
                )
        ).toThrow(FlameMintUnsupportedWalletError);
    });

    it('spends every coin: full burns through the reserve, the remainder in the last burn', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const utxos = [walletUtxo(1_000_000n)];

        const txs = await builder.sign(signing, spec(), utxos, []);

        expect(txs).toHaveLength(10);
        expect(txs.map(tx => tx.lockHeight)).toEqual(
            Array.from({ length: 10 }, (_, index) => 900_000 + index * 144)
        );
        const parsed = txs.map(parse);
        const last = parsed[parsed.length - 1];
        parsed.forEach((tx, index) => {
            expect(tx.lockTime).toBe(txs[index].lockHeight);
            // the first output that is not OP_RETURN: the node's, or the burn stays with the reserve
            expect(tx.getOutput(1).script).toEqual(outputScript(nodeAddress));
            expect(tx.getOutput(1).amount).toBe(546n);
        });
        parsed.slice(0, -1).forEach((tx, index) => {
            expect(tx.outputsLength).toBe(3);
            expect(tx.getOutput(0).amount).toBe(100_000n);
            expect(tx.getOutput(2).script).toEqual(outputScript(builder.reserveAddress));
            expect(inputOf(parsed[index + 1])).toEqual({ txid: txs[index].txid, index: 2 });
        });
        expect(last.outputsLength).toBe(2);
        expect(last.getOutput(0).amount! < 100_000n).toBe(true);
        paidFeeRates(parsed, utxos).forEach(rate => {
            expect(rate).toBeGreaterThanOrEqual(5);
            expect(rate).toBeLessThan(5.5);
        });
    });

    it('pays the node for spending its output at the rate given for it', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const feeRates = { burnTxSatVb: new Big(3), nodeOutputSatVb: new Big(20) };
        const utxos = [walletUtxo(350_000n)];

        const txs = (await builder.sign(signing, spec({ feeRates }), utxos, [])).map(parse);

        txs.forEach(tx => expect(tx.getOutput(1).amount).toBe(1_360n));
        txs.slice(0, -1).forEach(tx => {
            expect(Math.abs(tx.vsize - FLAME_MINT_BURN_TX_VBYTES)).toBeLessThanOrEqual(1);
        });
        paidFeeRates(txs, utxos).forEach(rate => {
            expect(rate).toBeGreaterThanOrEqual(3);
            expect(rate).toBeLessThan(3.5);
        });
    });

    it('rounds the node output up and never goes below dust', () => {
        expect(flameMintNodeOutput(new Big(8)).weiAmount).toBe(546n);
        expect(flameMintNodeOutput(new Big(8.1)).weiAmount).toBe(551n);
    });

    it('signs burns that follow each other without a gap or an overlap', async () => {
        const flameKey = (prefix: string) =>
            bech32m.encode(prefix, bech32m.toWords(new Uint8Array(56).fill(0x11)), 1000);
        const encoder = new FlameMintBurnScriptEncoder(BtcNetwork.MAINNET, {
            noticeBlocks: 6,
            gapBlocks: 10
        });
        const builder = new FlameMintCommitmentBuilder(wallet(), encoder);
        const plan = { ...spec().plan, flameAddress: flameKey('f') + flameKey('e') };

        const txs = await builder.sign(signing, spec({ plan }), [walletUtxo(350_000n)], []);

        const burns = txs.map(tx => {
            const script = Buffer.from(parse(tx).getOutput(0).script!);
            expect(script.subarray(0, 6).toString('latin1')).toBe('\x6a\x42BURN');
            expect(script).toHaveLength(68);
            return { start: script.readUInt32LE(62), duration: script.readUInt16LE(66) };
        });
        expect(burns).toEqual([
            { start: 900_017, duration: 144 },
            { start: 900_161, duration: 144 },
            { start: 900_305, duration: 144 },
            { start: 900_449, duration: 144 }
        ]);
    });

    it('starts the schedule at the given height', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const txs = await builder.sign(
            signing,
            spec({ startHeight: 900_144 }),
            [walletUtxo(350_000n)],
            []
        );

        expect(txs.map(tx => tx.lockHeight)).toEqual([900_144, 900_288, 900_432, 900_576]);
    });

    it('spaces the burns by their duration', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const plan = { ...spec().plan, durationBlocks: 1_008 };

        const txs = await builder.sign(signing, spec({ plan }), [walletUtxo(350_000n)], []);

        expect(txs.map(tx => tx.lockHeight)).toEqual([900_000, 901_008, 902_016, 903_024]);
    });

    it('returns a remainder too small to last the whole duration', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const plan = { ...spec().plan, durationBlocks: 1_008 };
        const burnsOf = async (funds: bigint) =>
            (await builder.sign(signing, spec({ plan }), [walletUtxo(funds)], []))
                .map(parse)
                .map(tx => tx.getOutput(0).amount!);

        const [, probe] = await burnsOf(110_000n);

        expect(await burnsOf(110_000n - probe + 1_008n)).toEqual([100_000n, 1_008n]);
        expect(await burnsOf(110_000n - probe + 1_007n)).toEqual([100_000n]);
    });

    it('burns a remainder above dust and returns one that is not', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const burnsOf = async (funds: bigint) =>
            (await builder.sign(signing, spec(), [walletUtxo(funds)], []))
                .map(parse)
                .map(tx => tx.getOutput(0).amount!);

        const [, probe] = await burnsOf(110_000n);
        const dust = 294n;

        expect(await burnsOf(110_000n - probe + dust + 1n)).toEqual([100_000n, dust + 1n]);
        expect(await burnsOf(110_000n - probe + dust)).toEqual([100_000n]);
    });

    it('sends the remainder to the wallet when it does not fund another period', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const txs = (await builder.sign(signing, spec(), [walletUtxo(102_200n)], [])).map(parse);

        expect(txs).toHaveLength(1);
        expect(txs[0].outputsLength).toBe(3);
        expect(txs[0].getOutput(0).amount).toBe(100_000n);
        expect(txs[0].getOutput(2).script).toEqual(outputScript(walletAddress));
        expect(paidFeeRates(txs, [walletUtxo(102_200n)])[0]).toBeLessThan(5.5);
    });

    it('leaves the remainder to the miners when the wallet change would be dust', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const txs = (await builder.sign(signing, spec(), [walletUtxo(101_750n)], [])).map(parse);

        expect(txs).toHaveLength(1);
        expect(txs[0].outputsLength).toBe(2);
        expect(txs[0].getOutput(0).amount).toBe(100_000n);
        expect(paidFeeRates(txs, [walletUtxo(101_750n)])[0]).toBeGreaterThanOrEqual(5);
    });

    it('rejects a plan for another node, a bad height or a burn Flame would ignore', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const sign = (overrides: Partial<FlameMintCommitmentSpec>) =>
            builder.sign(signing, spec(overrides), [walletUtxo(1_000_000n)], []);

        await expect(sign({ node: { ...node, btcAddress: 'bc1other' } })).rejects.toThrow(
            FlameMintInvalidPlanError
        );
        await expect(sign({ startHeight: -1 })).rejects.toThrow(FlameMintInvalidPlanError);
        await expect(sign({ plan: { ...spec().plan, burnPerPeriod: sats(143n) } })).rejects.toThrow(
            FlameMintInvalidPlanError
        );
        await expect(sign({ plan: { ...spec().plan, durationBlocks: 143 } })).rejects.toThrow(
            FlameMintInvalidPlanError
        );
        await expect(sign({ plan: { ...spec().plan, durationBlocks: 100_001 } })).rejects.toThrow(
            FlameMintInvalidPlanError
        );
    });

    it('signs every wallet input with its own derivation path', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const [opening] = await builder.sign(
            signing,
            spec(),
            [walletUtxo(400_000n), changeUtxo(600_000n)],
            []
        );

        const tx = parse(opening);
        expect(tx.inputsLength).toBe(2);
        expect(tx.getInput(0).finalScriptWitness).toHaveLength(2);
        expect(tx.getInput(1).finalScriptWitness).toHaveLength(2);
    });

    it('spends the wallet and the reserve together in the first transaction', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const reserve = reserveUtxo(150_000n, 'bb'.repeat(32), 2);
        const funding = [walletUtxo(400_000n), reserve];

        const txs = (await builder.sign(signing, spec(), [walletUtxo(400_000n)], [reserve])).map(
            parse
        );

        const opening = txs[0];
        expect(opening.inputsLength).toBe(2);
        expect(inputOf(opening)).toEqual({ txid: 'cd'.repeat(32), index: 0 });
        for (let index = 0; index < opening.inputsLength; index++) {
            expect(opening.getInput(index).finalScriptWitness).toHaveLength(2);
        }
        expect(opening.getOutput(2).script).toEqual(outputScript(builder.reserveAddress));
        expect(txs).toHaveLength(6);
        txs.slice(0, -1).forEach(tx => {
            for (let index = 0; index < tx.outputsLength; index++) {
                expect(tx.getOutput(index).script).not.toEqual(outputScript(walletAddress));
            }
        });
        paidFeeRates(txs, funding).forEach(rate => expect(rate).toBeGreaterThanOrEqual(5));
    });

    it('runs from the reserve alone', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const reserve = reserveUtxo(250_000n, 'aa'.repeat(32), 2);

        const txs = (await builder.sign(signing, spec(), [], [reserve])).map(parse);

        expect(txs).toHaveLength(3);
        expect(inputOf(txs[0])).toEqual({ txid: reserve.txid, index: 2 });
        expect(txs[0].getInput(0).finalScriptWitness).toHaveLength(2);
    });

    it('leaves out wallet and reserve outputs that cost more to spend than they hold', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const walletDust = { ...changeUtxo(341n), txid: 'e1'.repeat(32) };
        const reserveDust = reserveUtxo(294n, 'e2'.repeat(32), 2);

        const [opening] = await builder.sign(
            signing,
            spec(),
            [walletUtxo(1_000_000n), walletDust],
            [reserveDust]
        );

        const tx = parse(opening);
        expect(tx.inputsLength).toBe(1);
        expect(inputOf(tx)).toEqual({ txid: 'cd'.repeat(32), index: 0 });
    });

    it('refuses to start when the funds do not cover a burn above dust', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        await expect(builder.sign(signing, spec(), [walletUtxo(1_500n)], [])).rejects.toThrow(
            FlameMintInsufficientFundsError
        );

        await expect(
            builder.sign(signing, spec(), [walletUtxo(300n)], [reserveUtxo(300n)])
        ).rejects.toThrow(FlameMintInsufficientFundsError);
    });

    it('moves the wallet and the reserve into one reserve output', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const reserve = reserveUtxo(150_000n, 'bb'.repeat(32), 2);
        const funding = [walletUtxo(400_000n), reserve];

        const consolidation = await builder.signReserveConsolidation(
            signing,
            [walletUtxo(400_000n)],
            [reserve],
            new Big(5)
        );

        const tx = parse(consolidation);
        expect(tx.id).toBe(consolidation.txid);
        expect(tx.inputsLength).toBe(2);
        expect(tx.getInput(1).finalScriptWitness).toHaveLength(2);
        expect(tx.outputsLength).toBe(1);
        expect(tx.getOutput(0).script).toEqual(outputScript(builder.reserveAddress));
        expect(consolidation.reserveUtxo).toMatchObject({
            txid: consolidation.txid,
            vout: 0,
            value: tx.getOutput(0).amount!.toString()
        });
        expect(paidFeeRates([tx], funding)[0]).toBeGreaterThanOrEqual(5);
    });

    it('moves the reserve alone, so the old chain loses its input', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const reserve = reserveUtxo(250_000n);

        const consolidation = await builder.signReserveConsolidation(
            signing,
            [],
            [reserve],
            new Big(5)
        );

        expect(inputOf(parse(consolidation))).toEqual({ txid: reserve.txid, index: 1 });
    });

    it('refuses to consolidate nothing or only dust', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        await expect(builder.signReserveConsolidation(signing, [], [], new Big(5))).rejects.toThrow(
            FlameMintInsufficientFundsError
        );
        await expect(
            builder.signReserveConsolidation(
                signing,
                [walletUtxo(300n)],
                [reserveUtxo(300n)],
                new Big(5)
            )
        ).rejects.toThrow(FlameMintInsufficientFundsError);
    });

    it('builds the replacement chain on the consolidated reserve output', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const consolidation = await builder.signReserveConsolidation(
            signing,
            [walletUtxo(400_000n)],
            [reserveUtxo(150_000n)],
            new Big(5)
        );

        const txs = await builder.sign(
            signing,
            spec({ startHeight: 900_288 }),
            [],
            [consolidation.reserveUtxo]
        );

        expect(txs[0].lockHeight).toBe(900_288);
        expect(inputOf(parse(txs[0]))).toEqual({ txid: consolidation.txid, index: 0 });
    });

    it('sweeps the reserve back to the wallet address', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const refund = await builder.signRefund(
            signing,
            [reserveUtxo(50_000n, 'cd'.repeat(32)), reserveUtxo(300n, 'e5'.repeat(32), 0)],
            new Big(5)
        );

        const tx = Transaction.fromRaw(Buffer.from(refund.rawTx, 'hex'));
        expect(tx.inputsLength).toBe(1);
        expect(tx.outputsLength).toBe(1);
        expect(tx.getOutput(0).amount! < 50_000n).toBe(true);
        expect(tx.getOutput(0).script).toEqual(outputScript(walletAddress));
    });

    it('refuses to sweep an empty or dust reserve', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        await expect(builder.signRefund(signing, [], new Big(2))).rejects.toThrow(
            FlameMintNothingToRefundError
        );
        await expect(
            builder.signRefund(signing, [reserveUtxo(300n, 'cd'.repeat(32))], new Big(2))
        ).rejects.toThrow(FlameMintNothingToRefundError);
    });
});
