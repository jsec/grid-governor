import { entryListSchema } from '@grid-governor/core/schemas';
import { queryOptions } from '@tanstack/react-query';

import { api } from '../lib/api';

export function entryListQuery(seasonId: string) {
    return queryOptions({
        queryFn:  async () => api.get(`seasons/${seasonId}/entries`).json(entryListSchema),
        queryKey: ['seasons', seasonId, 'entries'],
    });
}
