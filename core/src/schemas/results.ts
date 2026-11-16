import { z } from 'zod';

const DATABASE_ID = /^[0-9]+$/;

const lapCountSchema = z.number().int().nonnegative();
const timeSchema = z.number().int().positive().nullable();

export const finishStatusSchema = z.enum(['classified', 'dnf', 'dns', 'dsq']);

export type FinishStatus = z.infer<typeof finishStatusSchema>;

export const resultRowInputSchema = z.object({
    bestLap: timeSchema,
    entryId: z.string().regex(DATABASE_ID),
    finishPosition: z.number().int().min(1).nullable(),
    finishStatus: finishStatusSchema,
    lapsCompleted: lapCountSchema,
    qualiLaps: lapCountSchema,
    raceBestLap: timeSchema,
    raceTime: timeSchema,
});

export const resultInputSchema = z
    .object({
        results: z.array(resultRowInputSchema).min(1),
        source: z.enum(['import', 'manual']),
    })
    .superRefine(({ results }, ctx) => {
        const entryIds = new Set(results.map(row => row.entryId));

        if (entryIds.size !== results.length) {
            ctx.addIssue({
                code: 'custom',
                message: 'Each entry can appear once',
                path: ['results'],
            });
        }

        const positions = [];

        for (const [index, row] of results.entries()) {
            if ((row.finishStatus === 'classified') !== (row.finishPosition !== null)) {
                ctx.addIssue({
                    code: 'custom',
                    message: 'Only classified finishers have a position',
                    path: ['results', index, 'finishPosition'],
                });
            }

            if (row.finishPosition !== null) {
                positions.push(row.finishPosition);
            }
        }

        positions.sort((a, b) => a - b);

        if (positions.some((position, index) => position !== index + 1)) {
            ctx.addIssue({
                code: 'custom',
                message: 'Classified positions must run 1, 2, 3… with no gaps or repeats',
                path: ['results'],
            });
        }
    });

export type ResultInput = z.infer<typeof resultInputSchema>;

export const resultSchema = resultRowInputSchema.extend({
    carNumber: z.number().int(),
    displayName: z.string(),
    editedAt: z.iso.datetime().nullable(),
    fastestLapPoints: z.number().int(),
    polePoints: z.number().int(),
    positionPoints: z.number().int(),
    source: z.enum(['import', 'manual']),
    totalPoints: z.number().int(),
});

export const resultListSchema = z.object({
    results: z.array(resultSchema),
});

export const standingSchema = z.object({
    carNumber: z.number().int(),
    displayName: z.string(),
    entryId: z.string(),
    place: z.number().int(),
    points: z.number().int(),
});

export const standingListSchema = z.object({
    standings: z.array(standingSchema),
});
