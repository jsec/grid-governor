import { describe, expect, it } from 'vitest';

import { lmuFile } from '../../../test/lmu-files.ts';
import { parseLmuFile } from './lmu.ts';

describe('parseLmuFile', () => {
    describe('reading drivers', () => {
        it('should read the car, the driver and the times in milliseconds', () => {
            const text = lmuFile('Race', [
                {
                    bestLap: '83.456',
                    carNumber: '01',
                    finishStatus: 'Finished Normally',
                    finishTime: '1800.1234',
                    laps: 20,
                    position: 1,
                    steamId: '76561190000000001',
                },
            ]);

            const rows = parseLmuFile('race', text);

            expect(rows).toStrictEqual([
                {
                    bestLap: 83_456,
                    carNumber: 1,
                    laps: 20,
                    name: 'Driver 1 & Co',
                    simIds: ['76561190000000001'],
                    status: 'classified',
                    totalTime: 1_800_123,
                },
            ]);
        });

        it('should give a driver with no SteamID no sim IDs', () => {
            const text = lmuFile('Race', [
                {
                    carNumber: '7',
                    finishStatus: 'Finished Normally',
                    laps: 20,
                    position: 1,
                },
            ]);

            const rows = parseLmuFile('race', text);

            expect(rows).toMatchObject([{ bestLap: null, simIds: [] }]);
        });

        it('should order drivers by position', () => {
            const text = lmuFile('Race', [
                { carNumber: '2', finishStatus: 'Finished Normally', laps: 20, position: 2 },
                { carNumber: '1', finishStatus: 'Finished Normally', laps: 20, position: 1 },
            ]);

            const rows = parseLmuFile('race', text);

            expect(rows).toMatchObject([{ carNumber: 1 }, { carNumber: 2 }]);
        });

        it('should read the Qualify element for qualifying', () => {
            const text = lmuFile('Qualify', [
                { bestLap: '82.5', carNumber: '7', finishStatus: 'None', laps: 6, position: 1 },
            ]);

            const rows = parseLmuFile('qualifying', text);

            expect(rows).toMatchObject([{ bestLap: 82_500, laps: 6 }]);
        });
    });

    describe('finish status', () => {
        it('should map each finish status and keep a race time only for classified drivers', () => {
            const text = lmuFile('Race', [
                {
                    carNumber: '1',
                    finishStatus: 'Finished Normally',
                    finishTime: '1800',
                    laps: 20,
                    position: 1,
                },
                {
                    carNumber: '2',
                    finishStatus: 'DNF',
                    finishTime: '900',
                    laps: 10,
                    position: 2,
                },
                {
                    carNumber: '3',
                    finishStatus: 'DQ',
                    finishTime: '1810',
                    laps: 20,
                    position: 3,
                },
                { carNumber: '4', finishStatus: 'None', laps: 0, position: 4 },
            ]);

            const rows = parseLmuFile('race', text);

            expect(rows).toMatchObject([
                { status: 'classified', totalTime: 1_800_000 },
                { status: 'dnf', totalTime: null },
                { status: 'dsq', totalTime: null },
                { status: 'dns', totalTime: null },
            ]);
        });
    });

    describe('rejected files', () => {
        it('should reject a qualifying file imported as a race', () => {
            const text = lmuFile('Qualify', [
                { carNumber: '7', finishStatus: 'None', laps: 6, position: 1 },
            ]);

            expect(() => parseLmuFile('race', text)).toThrow("This isn't a race file");
        });

        it('should reject an unknown finish status', () => {
            const text = lmuFile('Race', [
                { carNumber: '1', finishStatus: 'Retired', laps: 3, position: 1 },
            ]);

            expect(() => parseLmuFile('race', text)).toThrow("This isn't an LMU results file");
        });

        it('should reject an ACC results file', () => {
            expect(() => parseLmuFile('race', '{"sessionType":"R"}')).toThrow(
                "This isn't an LMU results file",
            );
        });

        it('should reject XML that is cut off', () => {
            expect(() => parseLmuFile('race', '<rFactorXML><RaceResults><Race>')).toThrow(
                "This isn't an LMU results file",
            );
        });
    });
});
