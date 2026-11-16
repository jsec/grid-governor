import { standingListSchema } from '@grid-governor/core/schemas';
import { queryOptions } from '@tanstack/react-query';

import { api } from '../lib/api';

export function standingListQuery(seasonId: string) {
    return queryOptions({
        queryFn: async () => api.get(`seasons/${seasonId}/standings`).json(standingListSchema),
        queryKey: ['seasons', seasonId, 'standings'],
    });
}
