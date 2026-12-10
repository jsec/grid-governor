import type { z } from 'zod';

import {
    entrySchema,
    importResponseSchema,
    leagueRolesSchema,
    leagueSchema,
    resultSchema,
    roundSchema,
    seasonSchema,
    type standingSchema,
} from '@grid-governor/core/schemas';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

export const server = setupServer();

export function entryFixture(overrides: Partial<z.infer<typeof entrySchema>> = {}) {
    return entrySchema.parse({
        carNumber: 7,
        createdAt: '2026-10-01T12:00:00.000Z',
        driver: {
            displayName: 'Dee Driver',
            id: '5',
            platform: 'iracing',
            simId: 'sim-1',
        },
        id: '11',
        seasonId: '7',
        status: 'confirmed',
        ...overrides,
    });
}

export function leagueFixture(overrides: Partial<z.infer<typeof leagueSchema>> = {}) {
    return leagueSchema.parse({
        banLengthRounds: null,
        createdAt: '2026-10-01T12:00:00.000Z',
        id: '1',
        name: 'Sunday Cup',
        organizationId: 'org-1',
        rulingSlaHours: 24,
        suspensionThresholdPoints: null,
        ...overrides,
    });
}

export function mockEntries(entries: z.infer<typeof entrySchema>[]) {
    server.use(http.get('*/api/seasons/7/entries', () => HttpResponse.json({ entries })));
}

export function mockInvitation(email: string, options: { error?: string } = {}) {
    server.use(
        http.get('*/api/auth/organization/get-invitation', ({ request }) => {
            if (options.error) {
                return HttpResponse.json(
                    { code: 'INVITATION_NOT_FOUND', message: options.error },
                    { status: 404 },
                );
            }

            const id = new URL(request.url).searchParams.get('id');

            return HttpResponse.json({
                createdAt: new Date().toISOString(),
                email,
                expiresAt: new Date(Date.now() + 60_000).toISOString(),
                id,
                inviterEmail: 'owner@example.com',
                inviterId: 'owner-1',
                organizationId: 'org-1',
                organizationName: 'Club',
                organizationSlug: 'club',
                role: 'member',
                status: 'pending',
            });
        }),
    );
}

export function mockLeague(overrides: Partial<z.infer<typeof leagueSchema>> = {}) {
    server.use(http.get('*/api/leagues/1', () => HttpResponse.json(leagueFixture(overrides))));
}

export function mockLeagueRoles(roles: z.input<typeof leagueRolesSchema>) {
    server.use(
        http.get('*/api/leagues/1/roles', () => HttpResponse.json(leagueRolesSchema.parse(roles))),
    );
}

export function mockMemberRole(role: string) {
    server.use(
        http.get('*/api/auth/organization/get-active-member-role', () =>
            HttpResponse.json({ role }),
        ),
    );
}

export function mockResultImport(imported: z.input<typeof importResponseSchema>) {
    server.use(
        http.post('*/api/rounds/3/results/import', () =>
            HttpResponse.json(importResponseSchema.parse(imported)),
        ),
    );
}

export function mockResults(results: z.infer<typeof resultSchema>[]) {
    server.use(http.get('*/api/rounds/:roundId/results', () => HttpResponse.json({ results })));
}

export function mockRounds(rounds: z.infer<typeof roundSchema>[]) {
    server.use(http.get('*/api/seasons/7/rounds', () => HttpResponse.json({ rounds })));
}

export function mockSeason(overrides: Partial<z.infer<typeof seasonSchema>> = {}) {
    server.use(http.get('*/api/seasons/7', () => HttpResponse.json(seasonFixture(overrides))));
}

export function mockSeasons(seasons: z.infer<typeof seasonSchema>[]) {
    server.use(http.get('*/api/leagues/1/seasons', () => HttpResponse.json({ seasons })));
}

export function mockStandings(standings: z.infer<typeof standingSchema>[]) {
    server.use(http.get('*/api/seasons/7/standings', () => HttpResponse.json({ standings })));
}

export function mockSession(email?: string) {
    server.use(
        http.get('*/api/auth/get-session', () => {
            if (!email) {
                return HttpResponse.json(null);
            }

            const timestamp = new Date().toISOString();

            return HttpResponse.json({
                session: {
                    createdAt: timestamp,
                    expiresAt: timestamp,
                    id: 'session-1',
                    token: 'session-token',
                    updatedAt: timestamp,
                    userId: 'user-1',
                },
                user: {
                    createdAt: timestamp,
                    email,
                    emailVerified: true,
                    id: 'user-1',
                    name: 'Member',
                    updatedAt: timestamp,
                },
            });
        }),
    );
}

export function resultFixture(overrides: Partial<z.infer<typeof resultSchema>> = {}) {
    return resultSchema.parse({
        bestLap: 89_456,
        carNumber: 7,
        displayName: 'Dee Driver',
        editedAt: '2026-11-08T06:00:00.000Z',
        entryId: '11',
        fastestLapPoints: 0,
        finishPosition: 1,
        finishStatus: 'classified',
        lapsCompleted: 20,
        polePoints: 0,
        positionPoints: 25,
        qualiLaps: 4,
        raceBestLap: 91_002,
        raceTime: 1_850_300,
        source: 'manual',
        totalPoints: 25,
        ...overrides,
    });
}

export function roundFixture(overrides: Partial<z.infer<typeof roundSchema>> = {}) {
    return roundSchema.parse({
        createdAt: '2026-10-01T12:00:00.000Z',
        id: '3',
        ordinal: 1,
        seasonId: '7',
        startsAt: null,
        track: 'Spa',
        ...overrides,
    });
}

export function seasonFixture(overrides: Partial<z.infer<typeof seasonSchema>> = {}) {
    return seasonSchema.parse({
        createdAt: '2026-10-01T12:00:00.000Z',
        dropWorst: 0,
        expiryRounds: null,
        fastestLapBonus: 0,
        hasResults: false,
        id: '7',
        leagueId: '1',
        name: '2026',
        platform: 'iracing',
        pointsScheme: [25, 18, 15],
        poleBonus: 0,
        ...overrides,
    });
}
