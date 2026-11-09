import { entrySchema } from '@grid-governor/core/schemas';
import { createTestDatabase, type TestDatabase } from '@grid-governor/core/testing/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestApp, seedOrganization, signIn } from '../../test/helpers.ts';

type TestRequest = {
    body?: object;
    email: string;
    method: string;
    path: string;
};

const routes = [
    {
        body: { carNumber: 9 },
        method: 'PUT',
        suffix: '',
    },
    {
        method: 'POST',
        suffix: '/withdraw',
    },
    {
        method: 'POST',
        suffix: '/reinstate',
    },
    {
        body: { displayName: 'Renamed' },
        method: 'PUT',
        suffix: '/driver',
    },
    {
        method: 'DELETE',
        suffix: '',
    },
];

describe('entry routes', () => {
    let fixture: TestDatabase;
    let seasonId: string;
    let deeId: string;
    let deeEntryPath: string;
    let maxEntryPath: string;
    let request: (options: TestRequest) => Promise<Response>;

    beforeEach(async () => {
        fixture = await createTestDatabase();
        await seedOrganization(fixture.db);

        const { leagueId } = await fixture.db
            .insertInto('league')
            .values({ name: 'Sunday Cup', organizationId: 'grid-club' })
            .returning('leagueId')
            .executeTakeFirstOrThrow();

        await fixture.db
            .insertInto('leagueMembership')
            .values([
                {
                    leagueId,
                    role: 'manager',
                    userId: 'member',
                },
                {
                    leagueId,
                    role: 'steward',
                    userId: 'driver',
                },
            ])
            .execute();

        const season = await fixture.db
            .insertInto('season')
            .values({
                leagueId,
                name: '2026',
                platform: 'iracing',
                pointsScheme: [25, 18, 15],
            })
            .returning('seasonId')
            .executeTakeFirstOrThrow();

        seasonId = season.seasonId;

        const [dee, max] = await fixture.db
            .insertInto('driver')
            .values([
                {
                    displayName: 'Dee Driver',
                    platform: 'iracing',
                    simId: 'sim-1',
                },
                {
                    displayName: 'Max Driver',
                    platform: 'iracing',
                    simId: 'sim-2',
                },
            ])
            .returning('driverId')
            .execute();

        deeId = dee.driverId;

        const [deeEntry, maxEntry] = await fixture.db
            .insertInto('entry')
            .values([
                {
                    carNumber: 1,
                    driverId: dee.driverId,
                    platform: 'iracing',
                    seasonId,
                    status: 'confirmed',
                },
                {
                    carNumber: 2,
                    driverId: max.driverId,
                    platform: 'iracing',
                    seasonId,
                    status: 'confirmed',
                },
            ])
            .returning('entryId')
            .execute();

        deeEntryPath = `/api/entries/${deeEntry.entryId}`;
        maxEntryPath = `/api/entries/${maxEntry.entryId}`;

        const { app, auth } = createTestApp(fixture.db);

        request = async ({ body, email, method, path }) => {
            const cookie = await signIn(auth, email);

            return app.request(path, {
                body: JSON.stringify(body),
                headers: { 'content-type': 'application/json', cookie },
                method,
            });
        };
    });

    afterEach(async () => {
        await fixture.destroy();
    });

    async function auditEntries() {
        return fixture.db
            .selectFrom('auditEntry')
            .select(['action', 'actorRole', 'changes', 'targetType'])
            .execute();
    }

    async function withdrawMax() {
        await fixture.db
            .updateTable('entry')
            .set({ status: 'withdrawn' })
            .where('carNumber', '=', 2)
            .execute();
    }

    describe('PUT /api/entries/:entryId', () => {
        it('should let a manager change the car number and record the change', async () => {
            const response = await request({
                body: { carNumber: 7 },
                email: 'member@example.test',
                method: 'PUT',
                path: deeEntryPath,
            });
            const body = await response.json();

            const entries = await auditEntries();

            expect(response.status).toBe(200);
            expect(entrySchema.parse(body)).toMatchObject({ carNumber: 7, seasonId });
            expect(entries).toStrictEqual([
                {
                    action: 'update',
                    actorRole: 'manager',
                    changes: [
                        {
                            field: 'carNumber',
                            from: 1,
                            to: 7,
                        },
                    ],
                    targetType: 'entry',
                },
            ]);
        });

        it('should record nothing when the number is unchanged', async () => {
            const response = await request({
                body: { carNumber: 1 },
                email: 'owner@example.test',
                method: 'PUT',
                path: deeEntryPath,
            });

            const entries = await auditEntries();

            expect(response.status).toBe(200);
            expect(entries).toStrictEqual([]);
        });

        it('should respond 409 to a number another entry holds', async () => {
            const response = await request({
                body: { carNumber: 2 },
                email: 'owner@example.test',
                method: 'PUT',
                path: deeEntryPath,
            });
            const body = await response.json();

            expect(response.status).toBe(409);
            expect(body).toStrictEqual({ error: 'That car number is taken in this season' });
        });

        it('should let an entry take the number of a withdrawn entry', async () => {
            await withdrawMax();

            const response = await request({
                body: { carNumber: 2 },
                email: 'owner@example.test',
                method: 'PUT',
                path: deeEntryPath,
            });

            expect(response.status).toBe(200);
        });

        it('should respond 400 to a car number over 999', async () => {
            const response = await request({
                body: { carNumber: 1000 },
                email: 'owner@example.test',
                method: 'PUT',
                path: deeEntryPath,
            });

            expect(response.status).toBe(400);
        });

        it('should respond 404 for an entry that does not exist', async () => {
            const response = await request({
                body: { carNumber: 7 },
                email: 'owner@example.test',
                method: 'PUT',
                path: '/api/entries/999',
            });

            expect(response.status).toBe(404);
        });
    });

    describe('POST /api/entries/:entryId/withdraw', () => {
        it('should withdraw the entry and record the change', async () => {
            const response = await request({
                email: 'member@example.test',
                method: 'POST',
                path: `${deeEntryPath}/withdraw`,
            });
            const body = await response.json();

            const entries = await auditEntries();

            expect(response.status).toBe(200);
            expect(entrySchema.parse(body).status).toBe('withdrawn');
            expect(entries).toMatchObject([
                {
                    action: 'update',
                    changes: [
                        {
                            field: 'status',
                            from: 'confirmed',
                            to: 'withdrawn',
                        },
                    ],
                },
            ]);
        });

        it('should record nothing for an entry already withdrawn', async () => {
            await withdrawMax();

            const response = await request({
                email: 'member@example.test',
                method: 'POST',
                path: `${maxEntryPath}/withdraw`,
            });

            const entries = await auditEntries();

            expect(response.status).toBe(200);
            expect(entries).toStrictEqual([]);
        });
    });

    describe('POST /api/entries/:entryId/reinstate', () => {
        it('should reinstate a withdrawn entry and record the change', async () => {
            await withdrawMax();

            const response = await request({
                email: 'member@example.test',
                method: 'POST',
                path: `${maxEntryPath}/reinstate`,
            });
            const body = await response.json();

            const entries = await auditEntries();

            expect(response.status).toBe(200);
            expect(entrySchema.parse(body).status).toBe('confirmed');
            expect(entries).toMatchObject([
                {
                    action: 'update',
                    changes: [
                        {
                            field: 'status',
                            from: 'withdrawn',
                            to: 'confirmed',
                        },
                    ],
                },
            ]);
        });

        it('should respond 409 when the number was taken after withdrawing', async () => {
            await withdrawMax();

            await fixture.db
                .updateTable('entry')
                .set({ carNumber: 2 })
                .where('carNumber', '=', 1)
                .execute();

            const response = await request({
                email: 'member@example.test',
                method: 'POST',
                path: `${maxEntryPath}/reinstate`,
            });
            const body = await response.json();

            expect(response.status).toBe(409);
            expect(body).toStrictEqual({ error: 'That car number is taken in this season' });
        });
    });

    describe('PUT /api/entries/:entryId/driver', () => {
        it('should rename the driver and record it against the driver', async () => {
            const response = await request({
                body: { displayName: ' Dee Racer ' },
                email: 'member@example.test',
                method: 'PUT',
                path: `${deeEntryPath}/driver`,
            });
            const body = await response.json();

            const entries = await auditEntries();

            expect(response.status).toBe(200);
            expect(entrySchema.parse(body).driver).toMatchObject({
                displayName: 'Dee Racer',
                id: deeId,
            });
            expect(entries).toStrictEqual([
                {
                    action: 'update',
                    actorRole: 'manager',
                    changes: [
                        {
                            field: 'displayName',
                            from: 'Dee Driver',
                            to: 'Dee Racer',
                        },
                    ],
                    targetType: 'driver',
                },
            ]);
        });

        it('should respond 409 for a driver who has claimed their profile', async () => {
            await fixture.db
                .updateTable('driver')
                .set({ userId: 'driver' })
                .where('driverId', '=', deeId)
                .execute();

            const response = await request({
                body: { displayName: 'Dee Racer' },
                email: 'owner@example.test',
                method: 'PUT',
                path: `${deeEntryPath}/driver`,
            });
            const body = await response.json();

            expect(response.status).toBe(409);
            expect(body).toStrictEqual({ error: 'That driver has claimed their profile' });
        });

        it('should respond 409 for a driver entered in another organization', async () => {
            await fixture.db
                .insertInto('organization')
                .values({
                    banLengthRounds: 3,
                    id: 'other-club',
                    name: 'Other Club',
                    slug: 'other-club',
                    suspensionThresholdPoints: 12,
                })
                .execute();

            const { leagueId } = await fixture.db
                .insertInto('league')
                .values({ name: 'Other Cup', organizationId: 'other-club' })
                .returning('leagueId')
                .executeTakeFirstOrThrow();

            const otherSeason = await fixture.db
                .insertInto('season')
                .values({
                    leagueId,
                    name: '2026',
                    platform: 'iracing',
                    pointsScheme: [25],
                })
                .returning('seasonId')
                .executeTakeFirstOrThrow();

            await fixture.db
                .insertInto('entry')
                .values({
                    carNumber: 1,
                    driverId: deeId,
                    platform: 'iracing',
                    seasonId: otherSeason.seasonId,
                })
                .execute();

            const response = await request({
                body: { displayName: 'Dee Racer' },
                email: 'owner@example.test',
                method: 'PUT',
                path: `${deeEntryPath}/driver`,
            });
            const body = await response.json();

            expect(response.status).toBe(409);
            expect(body).toStrictEqual({ error: 'That driver races in another organization' });
        });

        it('should respond 400 to an empty name', async () => {
            const response = await request({
                body: { displayName: ' ' },
                email: 'owner@example.test',
                method: 'PUT',
                path: `${deeEntryPath}/driver`,
            });

            expect(response.status).toBe(400);
        });
    });

    describe('DELETE /api/entries/:entryId', () => {
        it('should delete the entry and record what it held', async () => {
            const response = await request({
                email: 'member@example.test',
                method: 'DELETE',
                path: deeEntryPath,
            });

            const remaining = await fixture.db.selectFrom('entry').select('carNumber').execute();
            const entries = await auditEntries();

            expect(response.status).toBe(204);
            expect(remaining).toStrictEqual([{ carNumber: 2 }]);
            expect(entries).toStrictEqual([
                {
                    action: 'delete',
                    actorRole: 'manager',
                    changes: [
                        {
                            field: 'carNumber',
                            from: 1,
                            to: null,
                        },
                        {
                            field: 'driverId',
                            from: deeId,
                            to: null,
                        },
                        {
                            field: 'status',
                            from: 'confirmed',
                            to: null,
                        },
                    ],
                    targetType: 'entry',
                },
            ]);
        });

        it('should respond 409 for an entry with results', async () => {
            const { roundId } = await fixture.db
                .insertInto('round')
                .values({
                    ordinal: 1,
                    seasonId,
                    track: 'Spa',
                })
                .returning('roundId')
                .executeTakeFirstOrThrow();

            const { entryId } = await fixture.db
                .selectFrom('entry')
                .select('entryId')
                .where('carNumber', '=', 1)
                .executeTakeFirstOrThrow();

            await fixture.db
                .insertInto('result')
                .values({
                    entryId,
                    roundId,
                    seasonId,
                })
                .execute();

            const response = await request({
                email: 'owner@example.test',
                method: 'DELETE',
                path: deeEntryPath,
            });
            const body = await response.json();

            expect(response.status).toBe(409);
            expect(body).toStrictEqual({ error: 'That entry has results' });
        });
    });

    describe('access', () => {
        it.each(routes)('should respond 403 to a steward on $method $suffix', async route => {
            const response = await request({
                body: route.body,
                email: 'driver@example.test',
                method: route.method,
                path: `${deeEntryPath}${route.suffix}`,
            });

            const entries = await auditEntries();

            expect(response.status).toBe(403);
            expect(entries).toStrictEqual([]);
        });

        it.each(routes)('should respond 404 to a non-member on $method $suffix', async route => {
            const response = await request({
                body: route.body,
                email: 'global-admin@example.test',
                method: route.method,
                path: `${deeEntryPath}${route.suffix}`,
            });

            expect(response.status).toBe(404);
        });
    });
});
