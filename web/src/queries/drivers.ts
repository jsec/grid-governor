import type { Platform } from '@grid-governor/core/schemas';

import { driverSchema } from '@grid-governor/core/schemas';
import { queryOptions } from '@tanstack/react-query';
import { isNotFound } from '@tanstack/react-router';

import { api } from '../lib/api';

export function driverLookupQuery(platform: Platform, simId: string) {
    return queryOptions({
        queryFn: async () => {
            try {
                return await api.get('drivers', { searchParams: { platform, simId } })
                    .json(driverSchema);
            } catch (error) {
                if (isNotFound(error)) {
                    return null;
                }

                throw error;
            }
        },
        queryKey: ['drivers', platform, simId],
    });
}
