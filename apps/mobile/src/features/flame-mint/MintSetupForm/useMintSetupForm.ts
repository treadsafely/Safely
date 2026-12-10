import { useState } from 'react';

import { BTC_ASSET } from '@safely/core';
import {
    resolveAmountDecimals,
    useActiveFiat,
    useAppContext,
    useMainnetRate,
    useMintNodes,
    useNumberFormatter
} from '@safely/ux';

import {
    forecastMint,
    mintNodeCommissionPercent,
    useFlameMint,
    useMintFormat
} from '@mobile/entities/flame-mint';

export type MintAmountInputType = 'crypto' | 'fiat';

const SLIDER_STEP_BTC = 0.00001;
const DEFAULT_RESERVE_SHARE = 1 / 60;

function roundToStep(value: number): number {
    return Math.round(value / SLIDER_STEP_BTC) * SLIDER_STEP_BTC;
}

function sliderProgressOf(amount: number, max: number): number {
    return max > 0 ? Math.sqrt(Math.min(amount / max, 1)) : 0;
}

export function useMintSetupForm() {
    const mint = useFlameMint();
    const nodes = useMintNodes();
    const format = useMintFormat();
    const formatter = useNumberFormatter();
    const { numberFormatLocale } = useAppContext();
    const fiat = useActiveFiat();
    const rate = useMainnetRate(BTC_ASSET).data?.value.toNumber() ?? null;

    const initialBurnPerDay =
        mint.plan?.burnPerDayBtc ?? roundToStep(mint.availableBtc * DEFAULT_RESERVE_SHARE);

    const [inputType, setInputType] = useState<MintAmountInputType>('crypto');
    const [amountText, setAmountText] = useState(() => format.btcNumber(initialBurnPerDay));
    const [nodeId, setNodeId] = useState(mint.plan?.nodeId ?? null);

    const isFiat = inputType === 'fiat' && rate !== null;
    const decimals = resolveAmountDecimals(isFiat ? 'fiat' : 'crypto', undefined);

    const parseAmount = (text: string, places: number) => {
        try {
            return formatter.parseInput(text, places).parsed.toNumber();
        } catch {
            return 0;
        }
    };

    const inputAmount = parseAmount(amountText, decimals);
    const burnPerDayBtc = isFiat ? inputAmount / rate : inputAmount;

    const node = nodes.find(item => item.id === nodeId) ?? nodes.at(0) ?? null;
    const maxAmount = mint.availableBtc;
    const exceedsReserve = burnPerDayBtc > maxAmount;

    const forecast = exceedsReserve
        ? null
        : forecastMint({
              reserveBtc: maxAmount,
              burnPerDayBtc,
              priceSats: mint.currentPriceSats,
              commissionPercent: mintNodeCommissionPercent(node ?? undefined),
              now: Date.now()
          });

    const fiatNumber = (btc: number) =>
        formatter.formatFiat(rate === null ? 0 : btc * rate, {
            currencyDisplay: 'none',
            useGrouping: false
        });

    const textFor = (btc: number, type: MintAmountInputType) =>
        type === 'fiat' ? fiatNumber(btc) : format.btcNumber(btc);

    const formatFiat = (btc: number) =>
        formatter.formatFiat(rate === null ? 0 : btc * rate, {
            currencyDisplay: 'code',
            currency: fiat.id.symbol
        });

    const alternativeAmount = () => {
        if (isFiat) return format.btc(burnPerDayBtc);
        if (rate === null) return null;
        return formatFiat(burnPerDayBtc);
    };

    return {
        mode: mint.status === 'active' ? ('manage' as const) : ('start' as const),
        amountText,
        changeAmountText: setAmountText,
        decimals,
        decimalSeparator: numberFormatLocale.decimalSeparator,
        currencySymbol: isFiat ? fiat.id.symbol : BTC_ASSET.symbol,
        alternativeAmount: alternativeAmount(),
        switchInputType:
            rate === null
                ? undefined
                : () => {
                      const next = isFiat ? 'crypto' : 'fiat';
                      setInputType(next);
                      setAmountText(textFor(burnPerDayBtc, next));
                  },
        sliderProgress: sliderProgressOf(burnPerDayBtc, maxAmount),
        setSliderProgress: (progress: number) =>
            setAmountText(textFor(roundToStep(maxAmount * progress * progress), inputType)),
        maxAmount,
        exceedsReserve,
        forecast,
        node,
        setNodeId,
        canSubmit: node !== null && forecast !== null && forecast.days > 0,
        plan: node ? { burnPerDayBtc, nodeId: node.id } : null
    };
}
