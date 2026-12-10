import type { FinishStatus, ImportSession } from '@grid-governor/core/schemas';

import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

const IRACING_NO_LAP = -1;
const IRACING_TIME_UNITS_PER_MS = 10;

const IRACING_FINISH_STATUSES: Partial<Record<string, FinishStatus>> = {
    Disqualified: 'dsq',
    Running: 'classified',
};

const IRACING_SIMSESSION_NUMBERS = {
    qualifying: -1,
    race: 0,
} satisfies Record<ImportSession, number>;

const iracingTeamResultSchema = z.object({
    team_id: z.number().int(),
});

const iracingResultSchema = z.object({
    best_lap_time: z.number().int(),
    cust_id: z.number().int(),
    display_name: z.string(),
    finish_position: z.number().int().nonnegative(),
    laps_complete: z.number().int().nonnegative(),
    livery: z.object({ car_number: z.coerce.number().int() }),
    reason_out: z.string(),
});

const iracingSessionSchema = z.object({
    results: z.array(z.union([iracingTeamResultSchema, iracingResultSchema])),
    simsession_number: z.number().int(),
});

const iracingFileSchema = z
    .string()
    .transform((text, ctx) => {
        try {
            return JSON.parse(text);
        } catch {
            ctx.addIssue({ code: 'custom', message: 'Invalid JSON' });

            return z.NEVER;
        }
    })
    .pipe(z.object({ session_results: z.array(iracingSessionSchema) }));

export const parseIracingFile = (session: ImportSession, text: string) => {
    const iracingFile = iracingFileSchema.safeParse(text);

    if (!iracingFile.success) {
        throw new HTTPException(400, { message: "This isn't an iRacing results file" });
    }

    const iracingSession = iracingFile.data.session_results.find(
        candidate => candidate.simsession_number === IRACING_SIMSESSION_NUMBERS[session],
    );

    if (!iracingSession) {
        throw new HTTPException(400, { message: `This isn't a ${session} file` });
    }

    return iracingSession.results
        .map(result => {
            if ('team_id' in result) {
                throw new HTTPException(400, { message: "Team events can't be imported" });
            }

            return result;
        })
        .toSorted((first, second) => first.finish_position - second.finish_position)
        .map(result => {
            const hasBestLap = result.best_lap_time !== IRACING_NO_LAP;

            return {
                bestLap: hasBestLap
                    ? Math.round(result.best_lap_time / IRACING_TIME_UNITS_PER_MS)
                    : null,
                carNumber: result.livery.car_number,
                laps: result.laps_complete,
                name: result.display_name,
                simIds: [String(result.cust_id)],
                status: IRACING_FINISH_STATUSES[result.reason_out] ?? 'dnf',
                totalTime: null,
            };
        });
};
