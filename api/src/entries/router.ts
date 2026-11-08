import type { DB } from '@grid-governor/core/db/types';
import type { Kysely } from 'kysely';

import { driverRenameSchema, entryNumberSchema } from '@grid-governor/core/schemas';

import { lockEntry, requireLeaguePermission } from '../auth/access.ts';
import { factory } from '../factory.ts';
import { validateBody } from '../middleware/validator.ts';
import { deleteEntry, renameDriver, setEntryStatus, updateEntry } from './service.ts';

export const entryRouter = (db: Kysely<DB>) => {
    const router = factory.createApp();

    router.put('/:entryId{[0-9]+}', validateBody(entryNumberSchema), async (ctx) => {
        const entryId = ctx.req.param('entryId');

        const entry = await db.transaction().execute(async (tx) => {
            const leagueId = await lockEntry(tx, entryId);

            const actor = await requireLeaguePermission({
                db: tx,
                leagueId,
                permissions: { entry: ['create'] },
                userId: ctx.var.user.id,
            });

            return updateEntry(tx, {
                actor,
                entryId,
                input: ctx.req.valid('json'),
            });
        });

        return ctx.json(entry);
    });

    router.post('/:entryId{[0-9]+}/withdraw', async (ctx) => {
        const entryId = ctx.req.param('entryId');

        const entry = await db.transaction().execute(async (tx) => {
            const leagueId = await lockEntry(tx, entryId);

            const actor = await requireLeaguePermission({
                db: tx,
                leagueId,
                permissions: { entry: ['create'] },
                userId: ctx.var.user.id,
            });

            return setEntryStatus(tx, {
                actor,
                entryId,
                status: 'withdrawn',
            });
        });

        return ctx.json(entry);
    });

    router.post('/:entryId{[0-9]+}/reinstate', async (ctx) => {
        const entryId = ctx.req.param('entryId');

        const entry = await db.transaction().execute(async (tx) => {
            const leagueId = await lockEntry(tx, entryId);

            const actor = await requireLeaguePermission({
                db: tx,
                leagueId,
                permissions: { entry: ['create'] },
                userId: ctx.var.user.id,
            });

            return setEntryStatus(tx, {
                actor,
                entryId,
                status: 'confirmed',
            });
        });

        return ctx.json(entry);
    });

    router.put('/:entryId{[0-9]+}/driver', validateBody(driverRenameSchema), async (ctx) => {
        const entryId = ctx.req.param('entryId');

        const entry = await db.transaction().execute(async (tx) => {
            const leagueId = await lockEntry(tx, entryId);

            const actor = await requireLeaguePermission({
                db: tx,
                leagueId,
                permissions: { entry: ['create'] },
                userId: ctx.var.user.id,
            });

            return renameDriver(tx, {
                actor,
                entryId,
                input: ctx.req.valid('json'),
            });
        });

        return ctx.json(entry);
    });

    router.delete('/:entryId{[0-9]+}', async (ctx) => {
        const entryId = ctx.req.param('entryId');

        await db.transaction().execute(async (tx) => {
            const leagueId = await lockEntry(tx, entryId);

            const actor = await requireLeaguePermission({
                db: tx,
                leagueId,
                permissions: { entry: ['delete'] },
                userId: ctx.var.user.id,
            });

            await deleteEntry(tx, { actor, entryId });
        });

        return ctx.body(null, 204);
    });

    return router;
};
