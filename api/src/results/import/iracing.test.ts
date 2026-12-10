import { describe, expect, it } from 'vitest';

import { iracingFile } from '../../../test/iracing-files.ts';
import { parseIracingFile } from './iracing.ts';

describe('parseIracingFile', () => {
    it('should read the driver and the timing without a race time', () => {
        const text = iracingFile(0, [
            {
                bestLapTime: 900_732,
                carNumber: '007',
                custId: 301,
                finishPosition: 0,
                laps: 20,
            },
        ]);

        const rows = parseIracingFile('race', text);

        expect(rows).toStrictEqual([
            {
                bestLap: 90_073,
                carNumber: 7,
                laps: 20,
                name: 'Driver 301',
                simIds: ['301'],
                status: 'classified',
                totalTime: null,
            },
        ]);
    });

    it('should order results by finish position', () => {
        const text = iracingFile(0, [
            { carNumber: '2', custId: 302, finishPosition: 1, laps: 20 },
            { carNumber: '1', custId: 301, finishPosition: 0, laps: 20 },
        ]);

        const rows = parseIracingFile('race', text);

        expect(rows.map(row => row.simIds)).toStrictEqual([['301'], ['302']]);
    });

    it('should read a missing best lap as null', () => {
        const text = iracingFile(0, [{ carNumber: '1', custId: 301, finishPosition: 0, laps: 0 }]);

        const rows = parseIracingFile('race', text);

        expect(rows).toMatchObject([{ bestLap: null }]);
    });

    it('should read Disqualified as dsq and any other reason out as dnf', () => {
        const text = iracingFile(0, [
            {
                carNumber: '1',
                custId: 301,
                finishPosition: 0,
                laps: 20,
                reasonOut: 'Disqualified',
            },
            {
                carNumber: '2',
                custId: 302,
                finishPosition: 1,
                laps: 12,
                reasonOut: 'Disconnected',
            },
        ]);

        const rows = parseIracingFile('race', text);

        expect(rows).toMatchObject([{ status: 'dsq' }, { status: 'dnf' }]);
    });

    it('should read the qualifying session', () => {
        const text = iracingFile(-1, [
            {
                bestLapTime: 895_000,
                carNumber: '1',
                custId: 301,
                finishPosition: 0,
                laps: 3,
            },
        ]);

        const rows = parseIracingFile('qualifying', text);

        expect(rows).toMatchObject([{ bestLap: 89_500, laps: 3 }]);
    });

    it('should reject a file without the session', () => {
        const text = iracingFile(0, []);

        expect(() => parseIracingFile('qualifying', text)).toThrow("This isn't a qualifying file");
    });

    it('should reject a team event', () => {
        const text = JSON.stringify({
            session_results: [{ results: [{ team_id: -1 }], simsession_number: 0 }],
        });

        expect(() => parseIracingFile('race', text)).toThrow("Team events can't be imported");
    });

    it('should reject a file from another sim', () => {
        expect(() => parseIracingFile('race', '<rFactorXML />')).toThrow(
            "This isn't an iRacing results file",
        );
    });
});
