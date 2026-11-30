import type { Auth } from '@grid-governor/core/auth';
import type { DB } from '@grid-governor/core/db/types';
import type { Logger } from '@grid-governor/core/logging';
import type { Kysely } from 'kysely';
import type { Resend } from 'resend';

import { except } from 'hono/combine';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { requestId } from 'hono/request-id';
import { STATUS_CODES } from 'node:http';
import { z } from 'zod';

import type { ApiConfig } from './config/config.ts';

import { createInviteHandler } from './auth/invite-handler.ts';
import { driverRouter } from './drivers/router.ts';
import { entryRouter } from './entries/router.ts';
import { factory } from './factory.ts';
import { leagueMembershipRouter } from './league-memberships/router.ts';
import { leagueRouter } from './leagues/router.ts';
import { requestLogger } from './middleware/logger.ts';
import { requireSession } from './middleware/session.ts';
import { organizationRouter } from './organizations/router.ts';
import { roundRouter } from './rounds/router.ts';
import { seasonRouter } from './seasons/router.ts';

const constraintViolation = z.object({
    code: z.enum(['23503', '23505']),
    constraint: z.string().optional(),
});

const CONSTRAINT_MESSAGES = new Map([
    ['driver_platform_sim_id_key', 'A driver with that sim ID already exists on this platform'],
    ['entry_driver_id_platform_fkey', "That driver isn't on this season's platform"],
    ['entry_season_id_car_number_idx', 'That car number is taken in this season'],
    ['entry_season_id_driver_id_key', 'That driver is already entered in this season'],
    ['result_entry_id_season_id_fkey', 'That entry has results'],
]);

type AppDependencies = {
    auth: Auth;
    config: Pick<ApiConfig, 'INVITATION_FROM_EMAIL' | 'WEB_URL' | 'IMPORT_MAX_BYTES'>;
    db: Kysely<DB>;
    emails: Pick<Resend['emails'], 'send'>;
    logger: Logger;
};

export const createApp = ({ auth, config, db, emails, logger }: AppDependencies) => {
    const app = factory.createApp();

    const inviteHandler = createInviteHandler({
        authHandler: auth.handler,
        config,
        db,
        emails,
    });

    app.use(
        '/api/*',
        requestId(),
        requestLogger(logger),
        except(
            ['/api/auth/*', '/api/health'],
            csrf({ origin: config.WEB_URL }),
            requireSession(auth),
        ),
    );

    app.get('/api/health', ctx => ctx.json({ status: 'ok' }));
    app.on(['GET', 'POST'], '/api/auth/*', async ctx => inviteHandler(ctx.req.raw, ctx.var.logger));

    app.route('/api/drivers', driverRouter(db));
    app.route('/api/entries', entryRouter(db));
    app.route('/api/organizations', organizationRouter(db));
    app.route('/api/leagues', leagueRouter(db));
    app.route('/api/league-memberships', leagueMembershipRouter(db));
    app.route('/api/seasons', seasonRouter(db));
    app.route('/api/rounds', roundRouter(db, config));

    app.notFound(ctx => ctx.json({ error: STATUS_CODES[404] }, 404));

    app.onError((error, ctx) => {
        if (error instanceof HTTPException) {
            return ctx.json(
                {
                    error: error.message || STATUS_CODES[error.status],
                },
                error.status,
            );
        }

        const violation = constraintViolation.safeParse(error);

        if (violation.success) {
            const message = CONSTRAINT_MESSAGES.get(violation.data.constraint ?? '');

            return ctx.json({ error: message ?? STATUS_CODES[409] }, 409);
        }

        ctx.var.logger.error({ err: error }, 'Unhandled error');

        return ctx.json({ error: 'Internal error' }, 500);
    });

    return app;
};
