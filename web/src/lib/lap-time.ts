import { z } from 'zod';

const LAP_TIME = /^(?<minutes>\d+):(?<seconds>[0-5]\d)(?:\.(?<fraction>\d{1,3}))?$/;
const MILLISECONDS_PER_MINUTE = 60_000;
const MILLISECONDS_PER_SECOND = 1000;

export const lapTimeTextSchema = z
    .string()
    .trim()
    .refine(text => text === '' || LAP_TIME.test(text), 'Use m:ss.SSS')
    .transform(text => {
        const parts = LAP_TIME.exec(text)?.groups;

        if (!parts) {
            return null;
        }

        const fraction = parts.fraction ?? '';

        return (
            Number(parts.minutes) * MILLISECONDS_PER_MINUTE +
            Number(parts.seconds) * MILLISECONDS_PER_SECOND +
            Number(fraction.padEnd(3, '0'))
        );
    });

export function formatLapTime(milliseconds: number | null | undefined) {
    if (!milliseconds) {
        return '';
    }

    const minutes = Math.floor(milliseconds / MILLISECONDS_PER_MINUTE);
    const seconds = (milliseconds % MILLISECONDS_PER_MINUTE) / MILLISECONDS_PER_SECOND;

    return `${minutes}:${seconds.toFixed(3).padStart(6, '0')}`;
}
