import {
    leagueListSchema,
    leagueMembershipListSchema,
    leagueRolesSchema,
    leagueSchema,
} from '@grid-governor/core/schemas';
import { queryOptions } from '@tanstack/react-query';

import { api } from '../lib/api';

export function leagueListQuery(organizationId: string) {
    return queryOptions({
        queryFn: async () =>
            api.get(`organizations/${organizationId}/leagues`).json(leagueListSchema),
        queryKey: ['organizations', organizationId, 'leagues'],
    });
}

export function leagueMembershipListQuery(leagueId: string) {
    return queryOptions({
        queryFn: async () =>
            api.get(`leagues/${leagueId}/memberships`).json(leagueMembershipListSchema),
        queryKey: ['leagues', leagueId, 'memberships'],
    });
}

export function leagueQuery(leagueId: string) {
    return queryOptions({
        queryFn: async () => api.get(`leagues/${leagueId}`).json(leagueSchema),
        queryKey: ['leagues', leagueId],
    });
}

export function leagueRolesQuery(leagueId: string) {
    return queryOptions({
        queryFn: async () => api.get(`leagues/${leagueId}/roles`).json(leagueRolesSchema),
        queryKey: ['leagues', leagueId, 'roles'],
    });
}
