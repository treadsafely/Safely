import { useCallback, useMemo, useState } from 'react';

import type { MintNodeFormValues } from './validators';
import { validateMintNodeForm } from './validators';
import { useMintNodes, useMintNodesNetwork } from '../../../entities';

const EMPTY_VALUES: MintNodeFormValues = {
    name: '',
    delegationKey: '',
    feeAddress: '',
    commissionPercent: ''
};

export function useMintNodeForm() {
    const network = useMintNodesNetwork();
    const nodes = useMintNodes();
    const [values, setValues] = useState(EMPTY_VALUES);

    const setValue = useCallback(
        (key: keyof MintNodeFormValues, value: string) =>
            setValues(prev => ({ ...prev, [key]: value })),
        []
    );

    const { errors, result } = useMemo(
        () => validateMintNodeForm(values, network, nodes),
        [values, network, nodes]
    );

    return { values, errors, result, network, setValue };
}
