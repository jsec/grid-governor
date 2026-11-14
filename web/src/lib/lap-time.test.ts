import { describe, expect, it } from 'vitest';

import { formatLapTime, lapTimeTextSchema } from './lap-time';

describe('lap times', () => {
    describe('lapTimeTextSchema', () => {
        it('should read minutes, seconds and milliseconds', () => {
            const result = lapTimeTextSchema.parse('1:23.456');

            expect(result).toBe(83_456);
        });

        it('should read fewer than three fraction digits as tenths and hundredths', () => {
            const tenths = lapTimeTextSchema.parse('1:23.4');
            const hundredths = lapTimeTextSchema.parse('1:23.45');

            expect(tenths).toBe(83_400);
            expect(hundredths).toBe(83_450);
        });

        it('should read a race time over an hour', () => {
            const result = lapTimeTextSchema.parse('65:00.000');

            expect(result).toBe(3_900_000);
        });

        it('should read empty text as no time', () => {
            const result = lapTimeTextSchema.parse(' ');

            expect(result).toBeNull();
        });

        it('should reject seconds without minutes', () => {
            const result = lapTimeTextSchema.safeParse('83.456');

            expect(result.error?.issues[0]?.message).toBe('Use m:ss.SSS');
        });

        it('should reject 60 or more seconds', () => {
            const result = lapTimeTextSchema.safeParse('1:60.000');

            expect(result.success).toBe(false);
        });
    });

    describe('formatLapTime', () => {
        it('should write minutes, padded seconds and milliseconds', () => {
            const lap = formatLapTime(83_456);
            const shortLap = formatLapTime(65_004);
            const race = formatLapTime(3_900_000);

            expect(lap).toBe('1:23.456');
            expect(shortLap).toBe('1:05.004');
            expect(race).toBe('65:00.000');
        });

        it('should write nothing for no time', () => {
            const result = formatLapTime(null);

            expect(result).toBe('');
        });
    });
});
