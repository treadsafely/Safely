import { HDKey } from '@scure/bip32';
import { Address, NETWORK, OutScript, Script, Transaction } from '@scure/btc-signer';
import Big from 'big.js';
import { describe, expect, it } from 'vitest';

import type { BtcApiUtxo } from '../../../src/api/btc';
import { BtcAddress } from '../../../src/blockchain-api/btc/btc-address';
import { BtcXpub } from '../../../src/blockchain-api/btc/btc-xpub';
import { BtcTxChainInsufficientFundsError } from '../../../src/blockchain-api/btc/errors';
import type {
    FlameMintBurnInput,
    FlameMintCommitmentSpec,
    IFlameMintBurnScriptEncoder
} from '../../../src/blockchain-api/btc-mint';
import {
    FLAME_MINT_RESERVE_CHAIN,
    FlameMintBurnFormatUnspecifiedError,
    FlameMintCommitmentBuilder,
    FlameMintInvalidPlanError,
    FlameMintNothingToRefundError,
    FlameMintUnexpectedReserveError,
    FlameMintUnsupportedWalletError,
    UnspecifiedFlameMintBurnScriptEncoder
} from '../../../src/blockchain-api/btc-mint';
import type { SignableBtcWallet } from '../../../src/entities';
import { BtcAssetAmount, FlameAssetAmount } from '../../../src/entities/asset';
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

function wallet(overrides: Partial<SignableBtcWallet> = {}): SignableBtcWallet {
    return {
        type: BtcWalletType.NATIVE_SEGWIT,
        address: walletAddress,
        network: BtcNetwork.MAINNET,
        xpub,
        isPrevTxsRequired: false,
        sign: tx => signer.sign(tx),
        ...overrides
    } as SignableBtcWallet;
}

class RecordingEncoder implements IFlameMintBurnScriptEncoder {
    public readonly inputs: FlameMintBurnInput[] = [];

    public encode(input: FlameMintBurnInput): Uint8Array {
        this.inputs.push(input);
        return Script.encode(['RETURN', input.delegationKey]);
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
function feeRates(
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
    id: 'node-1',
    name: 'Node',
    emoji: '🔥',
    accent: 'orange',
    activeSince: 1,
    commissionBps: 200,
    feeAddress: nodeAddress,
    delegationKey: new Uint8Array(32).fill(1),
    minted: FlameAssetAmount.fromWeiAmount(0n),
    delegatorsCount: 0
};

function spec(overrides: Partial<FlameMintCommitmentSpec> = {}): FlameMintCommitmentSpec {
    return {
        plan: { nodeId: 'node-1', flameAddress: 'flame-1', burnPerPeriod: sats(100_000n) },
        node,
        periods: 3,
        startHeight: 900_000,
        feeRateSatVb: new Big(5),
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

    it('opens the chain from the wallet with the first burn, the reserve and the change', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const txs = await builder.signFromWallet(spec(), [walletUtxo(1_000_000n)], []);

        expect(txs.map(tx => tx.lockHeight)).toEqual([900_000, 900_144, 900_288]);
        const [opening, ...chain] = txs.map(parse);
        expect(opening.lockTime).toBe(900_000);
        expect(opening.outputsLength).toBe(4);
        expect(opening.getOutput(0).amount).toBe(98_000n);
        expect(opening.getOutput(1).amount).toBe(2_000n);
        expect(opening.getOutput(2).script).toEqual(outputScript(builder.reserveAddress));
        expect(opening.getOutput(3).script).toEqual(outputScript(walletAddress));
        expect(inputOf(chain[0])).toEqual({ txid: txs[0].txid, index: 2 });
        expect(inputOf(chain[1])).toEqual({ txid: txs[1].txid, index: 2 });
        chain.forEach(tx => {
            expect(tx.getOutput(0).amount).toBe(98_000n);
            expect(tx.getOutput(2).script).toEqual(outputScript(builder.reserveAddress));
        });
    });

    it('opens a single period without a reserve output', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const txs = await builder.signFromWallet(
            spec({ periods: 1 }),
            [walletUtxo(1_000_000n)],
            []
        );

        expect(txs).toHaveLength(1);
        const opening = parse(txs[0]);
        expect(opening.outputsLength).toBe(3);
        expect(opening.getOutput(2).script).toEqual(outputScript(walletAddress));
    });

    it('refuses to open the chain when the wallet does not cover it', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        await expect(builder.signFromWallet(spec(), [walletUtxo(150_000n)], [])).rejects.toThrow(
            BtcTxChainInsufficientFundsError
        );
    });

    it('continues the chain from the reserve output', async () => {
        const encoder = new RecordingEncoder();
        const builder = new FlameMintCommitmentBuilder(wallet(), encoder);
        const input = reserveUtxo(1_000_000n);

        const txs = await builder.signFromReserve(spec(), [input]);

        expect(txs.map(tx => tx.lockHeight)).toEqual([900_000, 900_144, 900_288]);
        expect(encoder.inputs[0]).toMatchObject({ flameAddress: 'flame-1' });
        const parsed = txs.map(parse);
        parsed.forEach((tx, index) => {
            expect(tx.id).toBe(txs[index].txid);
            expect(tx.lockTime).toBe(txs[index].lockHeight);
            expect(tx.getOutput(0).amount).toBe(98_000n);
            expect(tx.getOutput(1).amount).toBe(2_000n);
        });
        expect(inputOf(parsed[0])).toEqual({ txid: input.txid, index: 1 });
        expect(inputOf(parsed[1])).toEqual({ txid: txs[0].txid, index: 2 });
    });

    it('rejects a plan for another node, no periods, a dust node fee or nothing to burn', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const sign = (overrides: Partial<FlameMintCommitmentSpec>) =>
            builder.signFromReserve(spec(overrides), [reserveUtxo(1_000_000n)]);

        await expect(sign({ node: { ...node, id: 'node-2' } })).rejects.toThrow(
            FlameMintInvalidPlanError
        );
        await expect(sign({ periods: 0 })).rejects.toThrow(FlameMintInvalidPlanError);
        await expect(
            sign({ plan: { ...spec().plan, burnPerPeriod: sats(10_000n) } })
        ).rejects.toThrow(FlameMintInvalidPlanError);
        await expect(sign({ plan: { ...spec().plan, burnPerPeriod: sats(0n) } })).rejects.toThrow(
            FlameMintInvalidPlanError
        );
        await expect(sign({ node: { ...node, commissionBps: 10_000 } })).rejects.toThrow(
            FlameMintInvalidPlanError
        );
    });

    it('refuses to build burns while the protocol format is unspecified', async () => {
        const builder = new FlameMintCommitmentBuilder(
            wallet(),
            new UnspecifiedFlameMintBurnScriptEncoder()
        );

        await expect(builder.signFromWallet(spec(), [walletUtxo(1_000_000n)], [])).rejects.toThrow(
            FlameMintBurnFormatUnspecifiedError
        );
    });

    it('pays the fee rate on every transaction and leaves only dust in the reserve', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const utxos = [walletUtxo(400_000n), changeUtxo(600_000n)];

        const txs = (await builder.signFromWallet(spec(), utxos, [])).map(parse);

        expect(txs[0].inputsLength).toBe(2);
        feeRates(txs, utxos).forEach(rate => {
            expect(rate).toBeGreaterThanOrEqual(5);
            expect(rate).toBeLessThan(5.5);
        });
        const last = txs[txs.length - 1];
        expect(last.getOutput(2).amount).toBe(
            BtcAddress.dustLimit(builder.reserveAddress).weiAmount
        );
    });

    it('signs every wallet input with its own derivation path', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const [opening] = await builder.signFromWallet(
            spec(),
            [walletUtxo(400_000n), changeUtxo(600_000n)],
            []
        );

        const tx = parse(opening);
        expect(tx.getInput(0).finalScriptWitness).toHaveLength(2);
        expect(tx.getInput(1).finalScriptWitness).toHaveLength(2);
    });

    it('leaves the wallet change to the miners when it would be dust', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const probe = parse(
            (await builder.signFromWallet(spec(), [walletUtxo(1_000_000n)], []))[0]
        );
        const paidWithChange = 1_000_000n - outputsTotal(probe);
        const spentWithoutChange = outputsTotal(probe) - probe.getOutput(3).amount!;
        const tight = walletUtxo(spentWithoutChange + paidWithChange + 100n);

        const txs = (await builder.signFromWallet(spec(), [tight], [])).map(parse);

        expect(txs[0].outputsLength).toBe(3);
        expect(txs[0].getOutput(2).script).toEqual(outputScript(builder.reserveAddress));
        expect(feeRates(txs, [tight])[0]).toBeGreaterThanOrEqual(5);
    });

    it('sweeps what is left in the reserve into the new chain', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const leftover = reserveUtxo(50_000n, 'bb'.repeat(32), 2);
        const funding = [walletUtxo(400_000n), leftover];

        const txs = (await builder.signFromWallet(spec(), [walletUtxo(400_000n)], [leftover])).map(
            parse
        );

        const opening = txs[0];
        expect(opening.inputsLength).toBe(2);
        expect(inputOf(opening)).toEqual({ txid: 'cd'.repeat(32), index: 0 });
        for (let index = 0; index < opening.inputsLength; index++) {
            expect(opening.getInput(index).finalScriptWitness).toHaveLength(2);
        }
        expect(opening.getOutput(2).script).toEqual(outputScript(builder.reserveAddress));
        expect(opening.getOutput(3).script).toEqual(outputScript(walletAddress));
        feeRates(txs, funding).forEach(rate => expect(rate).toBeGreaterThanOrEqual(5));
    });

    it('leaves out wallet and reserve outputs that cost more to spend than they hold', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const walletDust = { ...changeUtxo(341n), txid: 'e1'.repeat(32) };
        const reserveDust = reserveUtxo(294n, 'e2'.repeat(32), 2);

        const [opening] = await builder.signFromWallet(
            spec(),
            [walletUtxo(1_000_000n), walletDust],
            [reserveDust]
        );

        const tx = parse(opening);
        expect(tx.inputsLength).toBe(1);
        expect(inputOf(tx)).toEqual({ txid: 'cd'.repeat(32), index: 0 });
    });

    it('refuses to start from a wallet that holds only dust', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        await expect(
            builder.signFromWallet(spec(), [walletUtxo(300n)], [reserveUtxo(300n)])
        ).rejects.toThrow(BtcTxChainInsufficientFundsError);
    });

    it('resumes from the reserve alone when it covers the chain', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());
        const leftover = reserveUtxo(1_000_000n, 'aa'.repeat(32), 2);

        const txs = (await builder.signFromWallet(spec(), [], [leftover])).map(parse);

        expect(txs).toHaveLength(3);
        expect(inputOf(txs[0])).toEqual({ txid: leftover.txid, index: 2 });
        expect(txs[0].getOutput(3).script).toEqual(outputScript(walletAddress));
    });

    it('omits the node fee output when the commission is zero', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const txs = await builder.signFromWallet(
            spec({ node: { ...node, commissionBps: 0 } }),
            [walletUtxo(1_000_000n)],
            []
        );

        const [opening, ...chain] = txs.map(parse);
        expect(opening.getOutput(0).amount).toBe(100_000n);
        expect(opening.getOutput(1).script).toEqual(outputScript(builder.reserveAddress));
        expect(inputOf(chain[0])).toEqual({ txid: txs[0].txid, index: 1 });
        chain.forEach(tx => expect(tx.outputsLength).toBe(2));
    });

    it('continues from the reserve output and ignores dust sent to the reserve', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const txs = await builder.signFromReserve(spec(), [
            reserveUtxo(330n, 'e3'.repeat(32), 0),
            reserveUtxo(1_000_000n)
        ]);

        expect(inputOf(parse(txs[0]))).toEqual({ txid: 'ab'.repeat(32), index: 1 });
    });

    it('refuses to continue from a reserve with no or several spendable outputs', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        await expect(builder.signFromReserve(spec(), [])).rejects.toThrow(
            FlameMintUnexpectedReserveError
        );
        await expect(
            builder.signFromReserve(spec(), [
                reserveUtxo(500_000n),
                reserveUtxo(500_000n, 'e4'.repeat(32), 0)
            ])
        ).rejects.toThrow(FlameMintUnexpectedReserveError);
    });

    it('refuses to continue from a reserve that does not cover the chain', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        await expect(builder.signFromReserve(spec(), [reserveUtxo(250_000n)])).rejects.toThrow(
            BtcTxChainInsufficientFundsError
        );
    });

    it('sweeps the reserve back to the wallet address', async () => {
        const builder = new FlameMintCommitmentBuilder(wallet(), new RecordingEncoder());

        const refund = await builder.signRefund(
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

        await expect(builder.signRefund([], new Big(2))).rejects.toThrow(
            FlameMintNothingToRefundError
        );
        await expect(
            builder.signRefund([reserveUtxo(300n, 'cd'.repeat(32))], new Big(2))
        ).rejects.toThrow(FlameMintNothingToRefundError);
    });
});
