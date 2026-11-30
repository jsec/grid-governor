import type { FinishStatus, ImportSession } from '@grid-governor/core/schemas';

import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

const ACC_NO_LAP = 2_147_483_647;
const CLASSIFIED_SHARE = 0.9;
const STEAM_PREFIX = /^S/;

const ACC_SESSION_TYPES = {
    qualifying: 'Q',
    race: 'R',
} satisfies Record<ImportSession, string>;

const accDriverSchema = z.object({
    firstName: z.string(),
    lastName: z.string(),
    playerId: z.string(),
});

const accResultSchema = z.object({
    car: z.object({
        drivers: z.array(accDriverSchema).min(1),
        raceNumber: z.number().int(),
    }),
    currentDriver: accDriverSchema,
    timing: z.object({
        bestLap: z.number().int(),
        lapCount: z.number().int().nonnegative(),
        totalTime: z.number().int(),
    }),
});

const accSessionSchema = z.object({
    sessionResult: z.object({
        leaderBoardLines: z.array(accResultSchema),
    }),
    sessionType: z.string(),
});

const accFileSchema = z
    .string()
    .transform((text, ctx) => {
        try {
            return JSON.parse(text);
        } catch {
            ctx.addIssue({ code: 'custom', message: 'Invalid JSON' });

            return z.NEVER;
        }
    })
    .pipe(accSessionSchema);

const accFinishStatus = (laps: number, leaderLaps: number): FinishStatus => {
    if (laps === 0) {
        return 'dns';
    }

    if (laps < leaderLaps * CLASSIFIED_SHARE) {
        return 'dnf';
    }

    return 'classified';
};

export const parseAccFile = (session: ImportSession, text: string) => {
    const accFile = accFileSchema.safeParse(text);

    if (!accFile.success) {
        throw new HTTPException(400, { message: "This isn't an ACC results file" });
    }

    if (accFile.data.sessionType !== ACC_SESSION_TYPES[session]) {
        throw new HTTPException(400, { message: `This isn't a ${session} file` });
    }

    const lines = accFile.data.sessionResult.leaderBoardLines;
    const [leader] = lines;
    const leaderLaps = leader?.timing.lapCount ?? 0;

    return lines.map(line => {
        const status = accFinishStatus(line.timing.lapCount, leaderLaps);
        const hasBestLap = line.timing.bestLap !== ACC_NO_LAP;
        const isClassified = status === 'classified';

        return {
            bestLap: hasBestLap ? line.timing.bestLap : null,
            carNumber: line.car.raceNumber,
            laps: line.timing.lapCount,
            name: `${line.currentDriver.firstName} ${line.currentDriver.lastName}`,
            simIds: line.car.drivers.map(driver => driver.playerId.replace(STEAM_PREFIX, '')),
            status,
            totalTime: isClassified ? line.timing.totalTime : null,
        };
    });
};
