import { type FlameKeyPath, FlameNetwork } from '../../../di/safely-flame';
import { assertUnreachable } from '../../../utils/types';
import { PortfolioNetworkType } from '../../portfolio/portfolio-network-type';

export function flameNetworkByPortfolioNetworkType(
    networkType: PortfolioNetworkType
): FlameNetwork {
    switch (networkType) {
        case PortfolioNetworkType.MAINNET:
            return FlameNetwork.MAINNET;
        case PortfolioNetworkType.TESTNET:
            return FlameNetwork.TESTNET;
        default:
            assertUnreachable(networkType);
    }
}

const BIP39_FLAME_NETWORK: Record<PortfolioNetworkType, FlameNetwork | null> = {
    [PortfolioNetworkType.MAINNET]: null,
    [PortfolioNetworkType.TESTNET]: FlameNetwork.TESTNET
};

export function bip39FlameNetwork(networkType: PortfolioNetworkType): FlameNetwork | null {
    return BIP39_FLAME_NETWORK[networkType];
}

export const FLAME_RECEIVING_KEY_PATH: FlameKeyPath = { branch: 0, index: 0 };
