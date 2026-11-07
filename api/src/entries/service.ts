import type { DB } from '@grid-governor/core/db/types';
import type { entryInputSchema, EntryStatus, Platform } from '@grid-governor/core/schemas';
import type { Kysely } from 'kysely';
import type { z } from 'zod';

import { sql } from 'kysely';
import { jsonBuildObject } from 'kysely/helpers/postgres';

import type { Actor } from '../audit.ts';

import { recordAudit } from '../audit.ts';

type DriverChoice = {
    actor: Actor;
    input: EntryInput;
    platform: Platform;
};

type EntryCreation = {
    actor: Actor;
    input: EntryInput;
    seasonId: string;
};

type EntryInput = z.infer<typeof entryInputSchema>;

const selectEntries = (db: Kysely<DB>) => {
    return db
        .selectFrom('entry')
        .innerJoin('driver', 'driver.driverId', 'entry.driverId')
        .select(eb => [
            'entry.carNumber',
            'entry.createdAt',
            'entry.entryId as id',
            'entry.seasonId',
            'entry.status',
            jsonBuildObject({
                displayName: eb.ref('driver.displayName'),
                id: sql<string>`driver.driver_id::text`,
                platform: eb.ref('driver.platform').$castTo<Platform>(),
                simId: eb.ref('driver.simId'),
            }).as('driver'),
        ])
        .$narrowType<{ status: EntryStatus }>();
};

const findOrCreateDriver = async (tx: Kysely<DB>, { actor, input, platform }: DriverChoice) => {
    if ('driverId' in input) {
        return input.driverId;
    }

    const created = await tx
        .insertInto('driver')
        .values({
            ...input.driver,
            platform,
        })
        .returning('driverId')
        .executeTakeFirstOrThrow();

    await recordAudit(tx, {
        action: 'create',
        actor,
        targetId: created.driverId,
        targetType: 'driver',
    });

    return created.driverId;
};

export const listEntries = (db: Kysely<DB>, seasonId: string) => {
    return selectEntries(db)
        .where('entry.seasonId', '=', seasonId)
        .orderBy(eb => eb('entry.status', '=', 'withdrawn'))
        .orderBy('entry.carNumber')
        .execute();
};

export const createEntry = async (tx: Kysely<DB>, { actor, input, seasonId }: EntryCreation) => {
    const season = await tx
        .selectFrom('season')
        .select('platform')
        .$narrowType<{ platform: Platform }>()
        .where('seasonId', '=', seasonId)
        .executeTakeFirstOrThrow();

    const driverId = await findOrCreateDriver(tx, {
        actor,
        input,
        platform: season.platform,
    });

    const created = await tx
        .insertInto('entry')
        .values({
            carNumber: input.carNumber,
            driverId,
            platform: season.platform,
            seasonId,
            status: 'confirmed',
        })
        .returning('entryId')
        .executeTakeFirstOrThrow();

    await recordAudit(tx, {
        action: 'create',
        actor,
        targetId: created.entryId,
        targetType: 'entry',
    });

    return selectEntries(tx)
        .where('entry.entryId', '=', created.entryId)
        .executeTakeFirstOrThrow();
};
