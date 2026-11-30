import type { DB } from '@grid-governor/core/db/types';
import type { Kysely } from 'kysely';

import { importFormSchema, resultInputSchema, roundInputSchema } from '@grid-governor/core/schemas';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';

import type { ApiConfig } from '../config/config.ts';

import {
    lockRound,
    requireLeague,
    requireLeaguePermission,
    requireMember,
    requireRound,
} from '../auth/access.ts';
import { factory } from '../factory.ts';
import { validateBody, validateForm } from '../middleware/validator.ts';
import { clearResults, draftResults, listResults, saveResults } from '../results/service.ts';
import { deleteLastRound, updateRound } from './service.ts';

export const roundRouter = (db: Kysely<DB>, config: Pick<ApiConfig, 'IMPORT_MAX_BYTES'>) => {
    const router = factory.createApp();

    router.put('/:roundId{[0-9]+}', validateBody(roundInputSchema), async ctx => {
        const roundId = ctx.req.param('roundId');

        const round = await db.transaction().execute(async tx => {
            const leagueId = await lockRound(tx, roundId);

            const actor = await requireLeaguePermission({
                db: tx,
                leagueId,
                permissions: { round: ['update'] },
                userId: ctx.var.user.id,
            });

            return updateRound(tx, {
                actor,
                input: ctx.req.valid('json'),
                roundId,
            });
        });

        return ctx.json(round);
    });

    router.delete('/:roundId{[0-9]+}', async ctx => {
        const roundId = ctx.req.param('roundId');

        await db.transaction().execute(async tx => {
            const leagueId = await lockRound(tx, roundId);

            const actor = await requireLeaguePermission({
                db: tx,
                leagueId,
                permissions: { round: ['update'] },
                userId: ctx.var.user.id,
            });

            await deleteLastRound(tx, { actor, roundId });
        });

        return ctx.body(null, 204);
    });

    router.get('/:roundId{[0-9]+}/results', async ctx => {
        const roundId = ctx.req.param('roundId');

        const leagueId = await requireRound(db, roundId);
        const organizationId = await requireLeague(db, leagueId);
        await requireMember(db, ctx.var.user.id, organizationId);

        const results = await listResults(db, roundId);

        return ctx.json({ results });
    });

    router.put('/:roundId{[0-9]+}/results', validateBody(resultInputSchema), async ctx => {
        const roundId = ctx.req.param('roundId');

        const results = await db.transaction().execute(async tx => {
            const leagueId = await lockRound(tx, roundId);

            const actor = await requireLeaguePermission({
                db: tx,
                leagueId,
                permissions: { result: ['update'] },
                userId: ctx.var.user.id,
            });

            return saveResults(tx, {
                actor,
                input: ctx.req.valid('json'),
                roundId,
            });
        });

        return ctx.json({ results });
    });

    router.delete('/:roundId{[0-9]+}/results', async ctx => {
        const roundId = ctx.req.param('roundId');

        await db.transaction().execute(async tx => {
            const leagueId = await lockRound(tx, roundId);

            const actor = await requireLeaguePermission({
                db: tx,
                leagueId,
                permissions: { result: ['update'] },
                userId: ctx.var.user.id,
            });

            await clearResults(tx, { actor, roundId });
        });

        return ctx.body(null, 204);
    });

    router.post(
        '/:roundId{[0-9]+}/results/import',
        bodyLimit({
            maxSize: config.IMPORT_MAX_BYTES,
            onError: () => {
                throw new HTTPException(413);
            },
        }),
        validateForm(importFormSchema),
        async ctx => {
            const roundId = ctx.req.param('roundId');
            const form = ctx.req.valid('form');

            const leagueId = await requireRound(db, roundId);

            await requireLeaguePermission({
                db,
                leagueId,
                permissions: { result: ['update'] },
                userId: ctx.var.user.id,
            });

            const text = await form.file.text();

            const draft = await draftResults(db, {
                roundId,
                session: form.session,
                text,
            });

            return ctx.json(draft);
        },
    );

    return router;
};
