import { driverSchema, type Platform } from '@grid-governor/core/schemas';
import { queryOptions } from '@tanstack/react-query';
import { HTTPError } from 'ky';

import { api } from '../lib/api';

export function driverLookupQuery(platform: Platform, simId: string) {
    return queryOptions({
        queryFn: async () => {
            try {
                return await api
                    .get('drivers', { searchParams: { platform, simId } })
                    .json(driverSchema);
            } catch (error) {
                if (error instanceof HTTPError && error.response.status === 404) {
                    return null;
                }

                throw error;
            }
        },
        queryKey: ['drivers', platform, simId],
    });
}
