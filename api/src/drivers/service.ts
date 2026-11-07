import type { DB } from '@grid-governor/core/db/types';
import type { Platform } from '@grid-governor/core/schemas';
import type { Kysely } from 'kysely';

import { HTTPException } from 'hono/http-exception';

export const findDriver = async (db: Kysely<DB>, platform: Platform, simId: string) => {
    const driver = await db
        .selectFrom('driver')
        .select([
            'displayName',
            'driverId as id',
            'platform',
            'simId',
        ])
        .$narrowType<{ platform: Platform }>()
        .where('platform', '=', platform)
        .where('simId', '=', simId)
        .executeTakeFirst();

    if (!driver) {
        throw new HTTPException(404);
    }

    return driver;
};
