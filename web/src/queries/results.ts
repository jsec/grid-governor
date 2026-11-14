import { resultListSchema } from '@grid-governor/core/schemas';
import { queryOptions } from '@tanstack/react-query';

import { api } from '../lib/api';

export function resultListQuery(roundId: string) {
    return queryOptions({
        queryFn: async () => api.get(`rounds/${roundId}/results`).json(resultListSchema),
        queryKey: ['rounds', roundId, 'results'],
    });
}
