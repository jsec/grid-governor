import type { FinishStatus, ImportSession } from '@grid-governor/core/schemas';

import { XMLParser } from 'fast-xml-parser';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';

const MS_PER_SECOND = 1000;

const LMU_FINISH_STATUSES = {
    'DNF': 'dnf',
    'DQ': 'dsq',
    'Finished Normally': 'classified',
    'None': 'dns',
} satisfies Record<string, FinishStatus>;

const LMU_SESSION_ELEMENTS = {
    qualifying: 'Qualify',
    race: 'Race',
} as const satisfies Record<ImportSession, string>;

const xmlParser = new XMLParser({
    isArray: name => name === 'Driver',
    parseTagValue: false,
});

const lmuTimeSchema = z.coerce
    .number()
    .transform(seconds => Math.round(seconds * MS_PER_SECOND))
    .nullable()
    .default(null);

const lmuResultSchema = z.object({
    BestLapTime: lmuTimeSchema,
    CarNumber: z.coerce.number().int(),
    FinishStatus: z.enum(['DNF', 'DQ', 'Finished Normally', 'None']),
    FinishTime: lmuTimeSchema,
    Laps: z.coerce.number().int().nonnegative(),
    Name: z.string(),
    Position: z.coerce.number().int(),
    SteamID: z.string().optional(),
});

const lmuSessionSchema = z.object({
    Driver: z.array(lmuResultSchema),
});

const lmuRaceResultsSchema = z.object({
    Qualify: lmuSessionSchema.optional(),
    Race: lmuSessionSchema.optional(),
});

const lmuDocumentSchema = z.object({
    rFactorXML: z.object({ RaceResults: lmuRaceResultsSchema }),
});

const lmuFileSchema = z
    .string()
    .transform((text, ctx) => {
        try {
            return xmlParser.parse(text);
        } catch {
            ctx.addIssue({ code: 'custom', message: 'Invalid XML' });

            return z.NEVER;
        }
    })
    .pipe(lmuDocumentSchema);

export const parseLmuFile = (session: ImportSession, text: string) => {
    const lmuFile = lmuFileSchema.safeParse(text);

    if (!lmuFile.success) {
        throw new HTTPException(400, { message: "This isn't an LMU results file" });
    }

    const lmuSession = lmuFile.data.rFactorXML.RaceResults[LMU_SESSION_ELEMENTS[session]];

    if (!lmuSession) {
        throw new HTTPException(400, { message: `This isn't a ${session} file` });
    }

    const drivers = lmuSession.Driver.toSorted((first, second) => first.Position - second.Position);

    return drivers.map(driver => {
        const status = LMU_FINISH_STATUSES[driver.FinishStatus];
        const isClassified = status === 'classified';

        return {
            bestLap: driver.BestLapTime,
            carNumber: driver.CarNumber,
            laps: driver.Laps,
            name: driver.Name,
            simIds: driver.SteamID ? [driver.SteamID] : [],
            status,
            totalTime: isClassified ? driver.FinishTime : null,
        };
    });
};
