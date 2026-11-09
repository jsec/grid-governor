import {
    entryListSchema,
    entrySchema,
    roundListSchema,
    roundSchema,
    seasonSchema,
} from '@grid-governor/core/schemas';
import { createTestDatabase, type TestDatabase } from '@grid-governor/core/testing/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestApp, seedOrganization, signIn } from '../../test/helpers.ts';

const seasonBody = {
    dropWorst: 0,
    expiryRounds: null,
    fastestLapBonus: 1,
    name: '2027',
    platform: 'iracing',
    pointsScheme: [25, 18, 15],
    poleBonus: 0,
};

type TestRequest = {
    body?: object;
    email: string;
    method: string;
    path: string;
};

const roundBody = {
    startsAt: null,
    track: 'Spa',
};

describe('season routes', () => {
    let fixture: TestDatabase;
    let leagueId: string;
    let request: (options: TestRequest) => Promise<Response>;

    beforeEach(async () => {
        fixture = await createTestDatabase();
        await seedOrganization(fixture.db);

        const league = await fixture.db
            .insertInto('league')
            .values({ name: 'Sunday Cup', organizationId: 'grid-club' })
            .returning('leagueId')
            .executeTakeFirstOrThrow();

        leagueId = league.leagueId;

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

    async function insertSeason(name: string) {
        const { seasonId } = await fixture.db
            .insertInto('season')
            .values({
                ...seasonBody,
                leagueId,
                name,
            })
            .returning('seasonId')
            .executeTakeFirstOrThrow();

        return seasonId;
    }

    async function addResult(seasonId: string) {
        const { driverId } = await fixture.db
            .insertInto('driver')
            .values({
                displayName: 'Dee Driver',
                platform: 'iracing',
                simId: 'sim-1',
            })
            .returning('driverId')
            .executeTakeFirstOrThrow();

        const { entryId } = await fixture.db
            .insertInto('entry')
            .values({
                carNumber: 7,
                driverId,
                platform: 'iracing',
                seasonId,
            })
            .returning('entryId')
            .executeTakeFirstOrThrow();

        const { roundId } = await fixture.db
            .insertInto('round')
            .values({
                ordinal: 1,
                seasonId,
                track: 'Spa',
            })
            .returning('roundId')
            .executeTakeFirstOrThrow();

        await fixture.db
            .insertInto('result')
            .values({
                entryId,
                roundId,
                seasonId,
            })
            .execute();
    }

    async function auditChanges() {
        return fixture.db
            .selectFrom('auditEntry')
            .select(['action', 'actorRole', 'changes', 'targetType'])
            .execute();
    }

    describe('GET /api/seasons/:seasonId', () => {
        it('should return the season to a member, with whether it has results', async () => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;
            await addResult(seasonId);

            const response = await request({
                email: 'driver@example.test',
                method: 'GET',
                path,
            });
            const body = await response.json();

            expect(response.status).toBe(200);
            expect(seasonSchema.parse(body)).toMatchObject({
                ...seasonBody,
                hasResults: true,
                id: seasonId,
                leagueId,
                name: '2026',
            });
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;

            const response = await request({
                email: 'global-admin@example.test',
                method: 'GET',
                path,
            });

            expect(response.status).toBe(404);
        });

        it.each(['/api/seasons/999', '/api/seasons/abc'])(
            'should respond 404 to %s',
            async path => {
                const response = await request({
                    email: 'owner@example.test',
                    method: 'GET',
                    path,
                });

                expect(response.status).toBe(404);
            },
        );
    });

    describe('PUT /api/seasons/:seasonId', () => {
        const unchanged = { ...seasonBody, name: '2026' };

        it('should let a manager rename the season and record the change', async () => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;

            const response = await request({
                body: seasonBody,
                email: 'member@example.test',
                method: 'PUT',
                path,
            });
            const body = await response.json();

            const changes = await auditChanges();

            expect(response.status).toBe(200);
            expect(seasonSchema.parse(body)).toMatchObject({ hasResults: false, name: '2027' });
            expect(changes).toStrictEqual([
                {
                    action: 'update',
                    actorRole: 'manager',
                    changes: [
                        {
                            field: 'name',
                            from: '2026',
                            to: '2027',
                        },
                    ],
                    targetType: 'season',
                },
            ]);
        });

        it('should change the scoring before the season has results', async () => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;

            const response = await request({
                body: {
                    ...unchanged,
                    pointsScheme: [10, 5],
                },
                email: 'owner@example.test',
                method: 'PUT',
                path,
            });
            const body = await response.json();

            const changes = await auditChanges();

            expect(response.status).toBe(200);
            expect(seasonSchema.parse(body)).toMatchObject({ pointsScheme: [10, 5] });
            expect(changes).toStrictEqual([
                {
                    action: 'update',
                    actorRole: 'owner',
                    changes: [
                        {
                            field: 'pointsScheme',
                            from: [25, 18, 15],
                            to: [10, 5],
                        },
                    ],
                    targetType: 'season',
                },
            ]);
        });

        it('should record nothing when no field changes', async () => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;

            const response = await request({
                body: unchanged,
                email: 'owner@example.test',
                method: 'PUT',
                path,
            });

            const changes = await auditChanges();

            expect(response.status).toBe(200);
            expect(changes).toStrictEqual([]);
        });

        it.each([
            ['dropWorst', 1],
            ['expiryRounds', 3],
            ['fastestLapBonus', 0],
            ['platform', 'acc'],
            ['pointsScheme', [25, 18, 15, 12]],
            ['poleBonus', 1],
        ])('should respond 409 to a %s change on a scored season', async (field, value) => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;
            await addResult(seasonId);

            const response = await request({
                body: {
                    ...unchanged,
                    [field]: value,
                },
                email: 'owner@example.test',
                method: 'PUT',
                path,
            });

            const changes = await auditChanges();

            expect(response.status).toBe(409);
            expect(changes).toStrictEqual([]);
        });

        it('should change the platform of a season without entries', async () => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;

            const response = await request({
                body: {
                    ...unchanged,
                    platform: 'acc',
                },
                email: 'owner@example.test',
                method: 'PUT',
                path,
            });
            const body = await response.json();

            expect(response.status).toBe(200);
            expect(seasonSchema.parse(body)).toMatchObject({ platform: 'acc' });
        });

        it('should respond 409 to a platform change on a season with entries', async () => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;
            const { driverId } = await fixture.db
                .insertInto('driver')
                .values({
                    displayName: 'Dee Driver',
                    platform: 'iracing',
                    simId: 'sim-1',
                })
                .returning('driverId')
                .executeTakeFirstOrThrow();
            await fixture.db
                .insertInto('entry')
                .values({
                    carNumber: 7,
                    driverId,
                    platform: 'iracing',
                    seasonId,
                })
                .execute();

            const response = await request({
                body: {
                    ...unchanged,
                    platform: 'acc',
                },
                email: 'owner@example.test',
                method: 'PUT',
                path,
            });

            const changes = await auditChanges();

            expect(response.status).toBe(409);
            expect(changes).toStrictEqual([]);
        });

        it('should rename a season with results when the scoring is unchanged', async () => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;
            await addResult(seasonId);

            const response = await request({
                body: seasonBody,
                email: 'owner@example.test',
                method: 'PUT',
                path,
            });
            const body = await response.json();

            expect(response.status).toBe(200);
            expect(seasonSchema.parse(body)).toMatchObject({ hasResults: true, name: '2027' });
        });

        it('should respond 403 to a steward on a scored season and record nothing', async () => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;
            await addResult(seasonId);

            const response = await request({
                body: {
                    ...unchanged,
                    poleBonus: 1,
                },
                email: 'driver@example.test',
                method: 'PUT',
                path,
            });

            const changes = await auditChanges();

            expect(response.status).toBe(403);
            expect(changes).toStrictEqual([]);
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const seasonId = await insertSeason('2026');
            const path = `/api/seasons/${seasonId}`;

            const response = await request({
                body: unchanged,
                email: 'global-admin@example.test',
                method: 'PUT',
                path,
            });

            expect(response.status).toBe(404);
        });
    });
});

describe('season round routes', () => {
    let fixture: TestDatabase;
    let seasonId: string;
    let roundsPath: string;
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
        roundsPath = `/api/seasons/${seasonId}/rounds`;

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
            .select(['action', 'actorRole', 'actorUserId', 'targetType'])
            .execute();
    }

    describe('GET /api/seasons/:seasonId/rounds', () => {
        it('should list the rounds to a member ordered by number', async () => {
            await fixture.db
                .insertInto('round')
                .values([
                    {
                        ordinal: 2,
                        seasonId,
                        track: 'Monza',
                    },
                    {
                        ordinal: 1,
                        seasonId,
                        track: 'Spa',
                    },
                ])
                .execute();

            const response = await request({
                email: 'driver@example.test',
                method: 'GET',
                path: roundsPath,
            });
            const body = await response.json();
            const { rounds } = roundListSchema.parse(body);

            expect(response.status).toBe(200);
            expect(rounds.map(({ ordinal, track }) => ({ ordinal, track }))).toStrictEqual([
                { ordinal: 1, track: 'Spa' },
                { ordinal: 2, track: 'Monza' },
            ]);
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const response = await request({
                email: 'global-admin@example.test',
                method: 'GET',
                path: roundsPath,
            });

            expect(response.status).toBe(404);
        });

        it('should respond 404 for a season that does not exist', async () => {
            const response = await request({
                email: 'owner@example.test',
                method: 'GET',
                path: '/api/seasons/999/rounds',
            });

            expect(response.status).toBe(404);
        });
    });

    describe('POST /api/seasons/:seasonId/rounds', () => {
        it('should let a manager add rounds numbered in order and record each', async () => {
            const ordinals = [];

            for (const track of ['Spa', 'Monza', 'Spa']) {
                const response = await request({
                    body: { ...roundBody, track },
                    email: 'member@example.test',
                    method: 'POST',
                    path: roundsPath,
                });
                const body = await response.json();

                expect(response.status).toBe(201);
                ordinals.push(roundSchema.parse(body).ordinal);
            }

            const entries = await auditEntries();

            expect(ordinals).toStrictEqual([1, 2, 3]);
            expect(entries).toHaveLength(3);
            expect(entries[0]).toStrictEqual({
                action: 'create',
                actorRole: 'manager',
                actorUserId: 'member',
                targetType: 'round',
            });
        });

        it('should store a start time given with an offset and return it in UTC', async () => {
            const response = await request({
                body: { ...roundBody, startsAt: '2026-11-08T14:00:00+10:00' },
                email: 'owner@example.test',
                method: 'POST',
                path: roundsPath,
            });
            const body = await response.json();

            expect(response.status).toBe(201);
            expect(roundSchema.parse(body)).toMatchObject({
                ordinal: 1,
                seasonId,
                startsAt: '2026-11-08T04:00:00.000Z',
                track: 'Spa',
            });
        });

        it('should respond 403 to a steward and record nothing', async () => {
            const response = await request({
                body: roundBody,
                email: 'driver@example.test',
                method: 'POST',
                path: roundsPath,
            });

            const entries = await auditEntries();

            expect(response.status).toBe(403);
            expect(entries).toStrictEqual([]);
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const response = await request({
                body: roundBody,
                email: 'global-admin@example.test',
                method: 'POST',
                path: roundsPath,
            });

            expect(response.status).toBe(404);
        });

        it('should respond 404 for a season that does not exist', async () => {
            const response = await request({
                body: roundBody,
                email: 'owner@example.test',
                method: 'POST',
                path: '/api/seasons/999/rounds',
            });

            expect(response.status).toBe(404);
        });

        it('should respond 400 to an empty track and a start time without an offset', async () => {
            const response = await request({
                body: { startsAt: '2026-11-08T14:00:00', track: ' ' },
                email: 'owner@example.test',
                method: 'POST',
                path: roundsPath,
            });
            const body = await response.json();

            expect(response.status).toBe(400);
            expect(body).toMatchObject({
                error: 'Invalid request',
                issues: [{ path: ['startsAt'] }, { path: ['track'] }],
            });
        });
    });
});

describe('season entry routes', () => {
    let fixture: TestDatabase;
    let seasonId: string;
    let entriesPath: string;
    let deeId: string;
    let maxId: string;
    let aceId: string;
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
        entriesPath = `/api/seasons/${seasonId}/entries`;

        const [dee, max, ace] = await fixture.db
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
                {
                    displayName: 'Ace Driver',
                    platform: 'acc',
                    simId: 'sim-1',
                },
            ])
            .returning('driverId')
            .execute();

        deeId = dee.driverId;
        maxId = max.driverId;
        aceId = ace.driverId;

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
            .select(['action', 'actorRole', 'actorUserId', 'targetType'])
            .execute();
    }

    describe('GET /api/seasons/:seasonId/entries', () => {
        it('should list the entries to a member, withdrawn last, then by car number', async () => {
            await fixture.db
                .insertInto('entry')
                .values([
                    {
                        carNumber: 3,
                        driverId: deeId,
                        platform: 'iracing',
                        seasonId,
                        status: 'withdrawn',
                    },
                    {
                        carNumber: 44,
                        driverId: maxId,
                        platform: 'iracing',
                        seasonId,
                        status: 'confirmed',
                    },
                ])
                .execute();

            const response = await request({
                email: 'driver@example.test',
                method: 'GET',
                path: entriesPath,
            });
            const body = await response.json();
            const { entries } = entryListSchema.parse(body);

            expect(response.status).toBe(200);
            expect(entries).toMatchObject([
                {
                    carNumber: 44,
                    driver: {
                        displayName: 'Max Driver',
                        id: maxId,
                        platform: 'iracing',
                        simId: 'sim-2',
                    },
                    seasonId,
                    status: 'confirmed',
                },
                {
                    carNumber: 3,
                    driver: { id: deeId },
                    status: 'withdrawn',
                },
            ]);
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const response = await request({
                email: 'global-admin@example.test',
                method: 'GET',
                path: entriesPath,
            });

            expect(response.status).toBe(404);
        });

        it('should respond 404 for a season that does not exist', async () => {
            const response = await request({
                email: 'owner@example.test',
                method: 'GET',
                path: '/api/seasons/999/entries',
            });

            expect(response.status).toBe(404);
        });
    });

    describe('POST /api/seasons/:seasonId/entries', () => {
        it('should let a manager enter a found driver as confirmed and record it', async () => {
            const response = await request({
                body: { carNumber: 7, driverId: deeId },
                email: 'member@example.test',
                method: 'POST',
                path: entriesPath,
            });
            const body = await response.json();

            const entries = await auditEntries();

            expect(response.status).toBe(201);
            expect(entrySchema.parse(body)).toMatchObject({
                carNumber: 7,
                driver: { displayName: 'Dee Driver', id: deeId },
                seasonId,
                status: 'confirmed',
            });
            expect(entries).toStrictEqual([
                {
                    action: 'create',
                    actorRole: 'manager',
                    actorUserId: 'member',
                    targetType: 'entry',
                },
            ]);
        });

        it("should create a new driver on the season's platform and record both", async () => {
            const response = await request({
                body: { carNumber: 0, driver: { displayName: ' New Driver ', simId: ' sim-9 ' } },
                email: 'owner@example.test',
                method: 'POST',
                path: entriesPath,
            });
            const body = await response.json();

            const entries = await auditEntries();

            expect(response.status).toBe(201);
            expect(entrySchema.parse(body).driver).toMatchObject({
                displayName: 'New Driver',
                platform: 'iracing',
                simId: 'sim-9',
            });
            expect(entries.map(entry => entry.targetType)).toStrictEqual(['driver', 'entry']);
        });

        describe('conflicts', () => {
            beforeEach(async () => {
                await fixture.db
                    .insertInto('entry')
                    .values({
                        carNumber: 7,
                        driverId: deeId,
                        platform: 'iracing',
                        seasonId,
                    })
                    .execute();
            });

            it('should respond 409 to a car number taken in the season', async () => {
                const response = await request({
                    body: { carNumber: 7, driverId: maxId },
                    email: 'owner@example.test',
                    method: 'POST',
                    path: entriesPath,
                });
                const body = await response.json();

                expect(response.status).toBe(409);
                expect(body).toStrictEqual({ error: 'That car number is taken in this season' });
            });

            it('should respond 409 to a driver already entered in the season', async () => {
                const response = await request({
                    body: { carNumber: 8, driverId: deeId },
                    email: 'owner@example.test',
                    method: 'POST',
                    path: entriesPath,
                });
                const body = await response.json();

                expect(response.status).toBe(409);
                expect(body).toStrictEqual({
                    error: 'That driver is already entered in this season',
                });
            });

            it('should respond 409 to a new driver whose sim ID is taken', async () => {
                const response = await request({
                    body: { carNumber: 8, driver: { displayName: 'Copy', simId: 'sim-2' } },
                    email: 'owner@example.test',
                    method: 'POST',
                    path: entriesPath,
                });
                const body = await response.json();

                const entries = await auditEntries();

                expect(response.status).toBe(409);
                expect(body).toStrictEqual({
                    error: 'A driver with that sim ID already exists on this platform',
                });
                expect(entries).toStrictEqual([]);
            });

            it('should respond 409 to a driver on another platform', async () => {
                const response = await request({
                    body: { carNumber: 8, driverId: aceId },
                    email: 'owner@example.test',
                    method: 'POST',
                    path: entriesPath,
                });
                const body = await response.json();

                expect(response.status).toBe(409);
                expect(body).toStrictEqual({
                    error: "That driver isn't on this season's platform",
                });
            });
        });

        it('should respond 403 to a steward and record nothing', async () => {
            const response = await request({
                body: { carNumber: 7, driverId: deeId },
                email: 'driver@example.test',
                method: 'POST',
                path: entriesPath,
            });

            const entries = await auditEntries();

            expect(response.status).toBe(403);
            expect(entries).toStrictEqual([]);
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const response = await request({
                body: { carNumber: 7, driverId: deeId },
                email: 'global-admin@example.test',
                method: 'POST',
                path: entriesPath,
            });

            expect(response.status).toBe(404);
        });

        it('should respond 400 to a car number over 999', async () => {
            const response = await request({
                body: { carNumber: 1000, driverId: deeId },
                email: 'owner@example.test',
                method: 'POST',
                path: entriesPath,
            });
            const body = await response.json();

            expect(response.status).toBe(400);
            expect(body).toMatchObject({ error: 'Invalid request' });
        });
    });
});
