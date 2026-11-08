import { z } from 'zod';

import { platformSchema } from './platforms.ts';

export const simIdSchema = z.string()
    .trim()
    .min(1)
    .max(64);

export const driverSchema = z.object({
    displayName: z.string(),
    id: z.string(),
    platform: platformSchema,
    simId: z.string(),
});

export const displayNameSchema = z.string()
    .trim()
    .min(1);

export const driverLookupSchema = z.object({
    platform: platformSchema,
    simId: simIdSchema,
});

export const driverRenameSchema = z.object({
    displayName: displayNameSchema,
});

export type DriverRenameInput = z.infer<typeof driverRenameSchema>;
