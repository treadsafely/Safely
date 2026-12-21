import { describe, expect, it } from 'vitest';

import type { MintScheduleCommitment } from '@safely/core';

import {
    resolveActiveMintCommitment,
    resolveMintStatus
} from '../../src/entities/flame-mint/overview';

const commitment = (status: MintScheduleCommitment['status']) =>
    ({ id: status, status }) as MintScheduleCommitment;

describe('mint status', () => {
    it('keeps a stalled commitment in force, so it can be replaced or stopped', () => {
        const stalled = commitment('stalled');

        expect(resolveMintStatus([stalled, commitment('ended')])).toBe('stalled');
        expect(resolveActiveMintCommitment([stalled])).toBe(stalled);
    });

    it('tells a running, a finished and a missing mint apart', () => {
        expect(resolveMintStatus([commitment('active')])).toBe('active');
        expect(resolveMintStatus([commitment('awaiting_funding')])).toBe('active');
        expect(resolveMintStatus([commitment('ended')])).toBe('stopped');
        expect(resolveMintStatus([])).toBe('none');
    });
});
