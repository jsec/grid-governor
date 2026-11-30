import { describe, expect, it } from 'vitest';

import { accFile } from '../../../test/acc-files.ts';
import { parseAccFile } from './acc.ts';

describe('parseAccFile', () => {
    describe('reading cars', () => {
        it('should read the car, the driver and the timing', () => {
            const text = accFile('R', [
                {
                    bestLap: 91_234,
                    carNumber: 7,
                    laps: 20,
                    steamIds: ['1001', '1002'],
                    totalTime: 1_800_000,
                },
            ]);

            const rows = parseAccFile('race', text);

            expect(rows).toStrictEqual([
                {
                    bestLap: 91_234,
                    carNumber: 7,
                    laps: 20,
                    name: 'Driver 1001',
                    simIds: ['1001', '1002'],
                    status: 'classified',
                    totalTime: 1_800_000,
                },
            ]);
        });

        it('should read the no-lap value as no best lap', () => {
            const text = accFile('Q', [{ carNumber: 7, laps: 0, steamIds: ['1001'] }]);

            const rows = parseAccFile('qualifying', text);

            expect(rows).toMatchObject([{ bestLap: null }]);
        });
    });

    describe('finish status', () => {
        it('should mark no laps dns, under 90% of the leader dnf, and the rest classified', () => {
            const text = accFile('R', [
                { carNumber: 1, laps: 20, steamIds: ['1001'], totalTime: 1_800_000 },
                { carNumber: 2, laps: 18, steamIds: ['1002'], totalTime: 1_810_000 },
                { carNumber: 3, laps: 17, steamIds: ['1003'], totalTime: 1_700_000 },
                { carNumber: 4, laps: 0, steamIds: ['1004'] },
            ]);

            const rows = parseAccFile('race', text);

            expect(rows).toMatchObject([
                { status: 'classified', totalTime: 1_800_000 },
                { status: 'classified', totalTime: 1_810_000 },
                { status: 'dnf', totalTime: null },
                { status: 'dns', totalTime: null },
            ]);
        });
    });

    describe('aborted sessions', () => {
        it('should mark every car dns when the leader has no laps', () => {
            const text = accFile('R', [
                { carNumber: 1, laps: 0, steamIds: ['1001'] },
                { carNumber: 2, laps: 0, steamIds: ['1002'] },
            ]);

            const rows = parseAccFile('race', text);

            expect(rows).toMatchObject([{ status: 'dns' }, { status: 'dns' }]);
        });
    });

    describe('rejected files', () => {
        it('should reject a qualifying file imported as a race', () => {
            const text = accFile('Q', []);

            expect(() => parseAccFile('race', text)).toThrow("This isn't a race file");
        });

        it('should reject text that is not JSON', () => {
            expect(() => parseAccFile('race', 'not json')).toThrow(
                "This isn't an ACC results file",
            );
        });

        it('should reject JSON that is not an ACC results file', () => {
            expect(() => parseAccFile('race', '{"laps":[]}')).toThrow(
                "This isn't an ACC results file",
            );
        });
    });
});
