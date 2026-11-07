import type { DB } from '@grid-governor/core/db/types';
import type { Kysely } from 'kysely';

import { driverLookupSchema } from '@grid-governor/core/schemas';

import { factory } from '../factory.ts';
import { validateQuery } from '../middleware/validator.ts';
import { findDriver } from './service.ts';

export const driverRouter = (db: Kysely<DB>) => {
    const router = factory.createApp();

    router.get('/', validateQuery(driverLookupSchema), async (ctx) => {
        const query = ctx.req.valid('query');

        const driver = await findDriver(db, query.platform, query.simId);

        return ctx.json(driver);
    });

    return router;
};
