import { useState } from 'react';

import { BTC_ASSET, FLAME_MINT_DEFAULT_DURATION_BLOCKS } from '@safely/core';
import {
    resolveAmountDecimals,
    useActiveFiat,
    useAppContext,
    useAvailableMintNodes,
    useMainnetRate,
    useNumberFormatter
} from '@safely/ux';

import {
    forecastMint,
    MIN_BURN_PER_DAY_SATS,
    type MintPlan,
    useFlameMint,
    useMintFormat
} from '@mobile/entities/flame-mint';

export type MintAmountInputType = 'crypto' | 'fiat';

const SLIDER_STEP_BTC = 0.00001;
const DEFAULT_RESERVE_SHARE = 1 / 60;
const SATS_PER_BTC = 100_000_000;
const MIN_BURN_PER_DAY_BTC = MIN_BURN_PER_DAY_SATS / SATS_PER_BTC;

function roundToStep(value: number): number {
    return Math.round(value / SLIDER_STEP_BTC) * SLIDER_STEP_BTC;
}

function suggestedBurn(amount: number, max: number): number {
    return Math.min(Math.max(roundToStep(amount), MIN_BURN_PER_DAY_BTC), max);
}

function isBelowMinimumBurn(amount: number): boolean {
    return amount > 0 && Math.round(amount * SATS_PER_BTC) < MIN_BURN_PER_DAY_SATS;
}

function sliderProgressOf(amount: number, max: number): number {
    return max > 0 ? Math.sqrt(Math.min(amount / max, 1)) : 0;
}

function durationOf(currentPlan: MintPlan | null): number {
    return currentPlan?.durationBlocks ?? FLAME_MINT_DEFAULT_DURATION_BLOCKS;
}

export function useMintSetupForm() {
    const mint = useFlameMint();
    const nodes = useAvailableMintNodes();
    const format = useMintFormat();
    const formatter = useNumberFormatter();
    const { numberFormatLocale } = useAppContext();
    const fiat = useActiveFiat();
    const rate = useMainnetRate(BTC_ASSET).data?.value.toNumber() ?? null;

    const durationBlocks = durationOf(mint.plan);
    const initialBurnPerDay =
        mint.plan?.burnPerDayBtc ??
        suggestedBurn(mint.availableBtc * DEFAULT_RESERVE_SHARE, mint.availableBtc);

    const [inputType, setInputType] = useState<MintAmountInputType>('crypto');
    const [amountText, setAmountText] = useState(() => format.btcNumber(initialBurnPerDay));
    const [nodeBtcAddress, setNodeBtcAddress] = useState(mint.plan?.nodeBtcAddress ?? null);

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

    const node = nodes.find(item => item.btcAddress === nodeBtcAddress) ?? nodes.at(0) ?? null;
    const maxAmount = mint.availableBtc;
    const exceedsReserve = burnPerDayBtc > maxAmount;
    const isBelowMinimum = isBelowMinimumBurn(burnPerDayBtc);

    const forecast = exceedsReserve
        ? null
        : forecastMint({
              reserveBtc: maxAmount,
              burnPerDayBtc,
              durationBlocks,
              priceSats: mint.currentPriceSats,
              feeRates: mint.feeRates,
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
        mode: mint.activeCommitment ? ('manage' as const) : ('start' as const),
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
            setAmountText(
                textFor(suggestedBurn(maxAmount * progress * progress, maxAmount), inputType)
            ),
        maxAmount,
        exceedsReserve,
        isBelowMinimum,
        minAmount: MIN_BURN_PER_DAY_BTC,
        forecast,
        nodes,
        node,
        setNodeBtcAddress,
        canSubmit: node !== null && !isBelowMinimum && forecast !== null && forecast.days > 0,
        plan: node ? { burnPerDayBtc, durationBlocks, nodeBtcAddress: node.btcAddress } : null
    };
}
