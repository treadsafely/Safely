import type { HDKey } from '@scure/bip32';

import { assertBtcFeeIsNotAbsurd } from './assert-btc-fee';
import type { BtcSigningRequest, IBtcSigner, IBtcSigningResource } from './I-btc-signer';
import type { IBtcNodeProducer } from '../../derivation/btc/I-btc-node-producer';

export class BtcKeypairSigner implements IBtcSigner {
    constructor(private readonly nodeProducer: IBtcNodeProducer) {}

    public async unlock(): Promise<IBtcSigningResource> {
        return new BtcKeypairSigningResource(await this.nodeProducer.getPortfolioDerivation());
    }

    public async sign(request: BtcSigningRequest): Promise<Buffer> {
        using resource = await this.unlock();
        return resource.sign(request);
    }
}

class BtcKeypairSigningResource implements IBtcSigningResource {
    #node: HDKey | null;

    constructor(node: HDKey) {
        this.#node = node;
    }

    public async sign({ psbt, utxos }: BtcSigningRequest): Promise<Buffer> {
        const node = this.#node;
        if (!node) {
            throw new Error('the signing resource is already disposed');
        }

        for (let i = 0; i < utxos.length; i++) {
            const u = utxos[i];
            let changeNode: HDKey | undefined;
            let addressNode: HDKey | undefined;

            try {
                changeNode = node.deriveChild(u.derivationPath.change);
                addressNode = changeNode.deriveChild(u.derivationPath.addressIndex);

                const privateKey = addressNode.privateKey;

                if (!privateKey) {
                    throw new Error(`Missing private key for input ${i}`);
                }

                if (!psbt.signIdx(privateKey, i)) {
                    throw new Error(`Invalid signature for input ${i}`);
                }
            } finally {
                addressNode?.wipePrivateData();
                changeNode?.wipePrivateData();
            }
        }

        psbt.finalize();

        assertBtcFeeIsNotAbsurd(psbt);

        return Buffer.from(psbt.extract());
    }

    public [Symbol.dispose](): void {
        this.#node?.wipePrivateData();
        this.#node = null;
    }
}
