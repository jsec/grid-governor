import type { DB } from '@grid-governor/core/db/types';
import type {
    DriverRenameInput,
    EntryInput,
    EntryNumber,
    EntryStatus,
    Platform,
} from '@grid-governor/core/schemas';
import type { Kysely } from 'kysely';

import { HTTPException } from 'hono/http-exception';
import { sql } from 'kysely';
import { jsonBuildObject } from 'kysely/helpers/postgres';

import type { Actor } from '../audit.ts';

import { listChanges, recordAudit } from '../audit.ts';

const deletedFields = ['carNumber', 'driverId', 'status'] as const;

type DriverChoice = {
    actor: Actor;
    input: EntryInput;
    platform: Platform;
};

type DriverRename = {
    actor: Actor;
    entryId: string;
    input: DriverRenameInput;
};

type EntryCreation = {
    actor: Actor;
    input: EntryInput;
    seasonId: string;
};

type EntryDeletion = {
    actor: Actor;
    entryId: string;
};

type EntryStatusChange = {
    actor: Actor;
    entryId: string;
    status: EntryStatus;
};

type EntryUpdate = {
    actor: Actor;
    entryId: string;
    input: EntryNumber;
};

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

export const updateEntry = async (tx: Kysely<DB>, { actor, entryId, input }: EntryUpdate) => {
    const current = await selectEntries(tx)
        .where('entry.entryId', '=', entryId)
        .executeTakeFirstOrThrow();

    const changes = listChanges(['carNumber'], current, input);

    if (changes.length === 0) {
        return current;
    }

    await tx
        .updateTable('entry')
        .set(input)
        .where('entryId', '=', entryId)
        .execute();

    await recordAudit(tx, {
        action: 'update',
        actor,
        changes,
        targetId: entryId,
        targetType: 'entry',
    });

    return selectEntries(tx)
        .where('entry.entryId', '=', entryId)
        .executeTakeFirstOrThrow();
};

export const setEntryStatus = async (
    tx: Kysely<DB>,
    { actor, entryId, status }: EntryStatusChange,
) => {
    const current = await selectEntries(tx)
        .where('entry.entryId', '=', entryId)
        .executeTakeFirstOrThrow();

    if (current.status === status) {
        return current;
    }

    await tx
        .updateTable('entry')
        .set({ status })
        .where('entryId', '=', entryId)
        .execute();

    await recordAudit(tx, {
        action: 'update',
        actor,
        changes: [
            {
                field: 'status',
                from: current.status,
                to: status,
            },
        ],
        targetId: entryId,
        targetType: 'entry',
    });

    return selectEntries(tx)
        .where('entry.entryId', '=', entryId)
        .executeTakeFirstOrThrow();
};

export const renameDriver = async (
    tx: Kysely<DB>,
    { actor, entryId, input }: DriverRename,
) => {
    const driver = await tx
        .selectFrom('entry')
        .innerJoin('driver', 'driver.driverId', 'entry.driverId')
        .select(['driver.displayName', 'driver.driverId', 'driver.userId'])
        .where('entry.entryId', '=', entryId)
        .forUpdate('driver')
        .executeTakeFirstOrThrow();

    if (driver.userId !== null) {
        throw new HTTPException(409, { message: 'That driver has claimed their profile' });
    }

    const outsideEntry = await tx
        .selectFrom('entry')
        .innerJoin('season', 'season.seasonId', 'entry.seasonId')
        .innerJoin('league', 'league.leagueId', 'season.leagueId')
        .select('entry.entryId')
        .where('entry.driverId', '=', driver.driverId)
        .where('league.organizationId', '<>', actor.organizationId)
        .executeTakeFirst();

    if (outsideEntry) {
        throw new HTTPException(409, { message: 'That driver races in another organization' });
    }

    const changes = listChanges(['displayName'], driver, input);

    if (changes.length > 0) {
        await tx
            .updateTable('driver')
            .set(input)
            .where('driverId', '=', driver.driverId)
            .execute();

        await recordAudit(tx, {
            action: 'update',
            actor,
            changes,
            targetId: driver.driverId,
            targetType: 'driver',
        });
    }

    return selectEntries(tx)
        .where('entry.entryId', '=', entryId)
        .executeTakeFirstOrThrow();
};

export const deleteEntry = async (tx: Kysely<DB>, { actor, entryId }: EntryDeletion) => {
    const entry = await tx
        .selectFrom('entry')
        .select(deletedFields)
        .where('entryId', '=', entryId)
        .executeTakeFirstOrThrow();

    await tx
        .deleteFrom('entry')
        .where('entryId', '=', entryId)
        .execute();

    const changes = deletedFields.map(field => ({
        field,
        from: entry[field],
        to: null,
    }));

    await recordAudit(tx, {
        action: 'delete',
        actor,
        changes,
        targetId: entryId,
        targetType: 'entry',
    });
};
