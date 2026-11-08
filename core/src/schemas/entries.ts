import { z } from 'zod';

import { displayNameSchema, driverSchema, simIdSchema } from './drivers.ts';

const DATABASE_ID = /^[0-9]+$/;

const carNumberSchema = z.number()
    .int()
    .min(0)
    .max(999);

export const entryStatusSchema = z.enum([
    'confirmed',
    'declined',
    'pending',
    'withdrawn',
]);

export type EntryStatus = z.infer<typeof entryStatusSchema>;

export const entrySchema = z.object({
    carNumber: z.number().int(),
    createdAt: z.iso.datetime(),
    driver: driverSchema,
    id: z.string(),
    seasonId: z.string(),
    status: entryStatusSchema,
});

export const entryListSchema = z.object({
    entries: z.array(entrySchema),
});

export const entryInputSchema = z.union([
    z.object({
        carNumber: carNumberSchema,
        driverId: z.string().regex(DATABASE_ID),
    }),
    z.object({
        carNumber: carNumberSchema,
        driver: z.object({
            displayName: displayNameSchema,
            simId: simIdSchema,
        }),
    }),
]);

export type EntryInput = z.infer<typeof entryInputSchema>;

export const entryNumberSchema = z.object({
    carNumber: carNumberSchema,
});

export type EntryNumber = z.infer<typeof entryNumberSchema>;
