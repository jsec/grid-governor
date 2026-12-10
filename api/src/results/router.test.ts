import {
    importResponseSchema,
    resultListSchema,
    standingListSchema,
} from '@grid-governor/core/schemas';
import { createTestDatabase, type TestDatabase } from '@grid-governor/core/testing/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { accFile } from '../../test/acc-files.ts';
import { createTestApp, seedOrganization, signIn } from '../../test/helpers.ts';
import { iracingFile } from '../../test/iracing-files.ts';
import { lmuFile } from '../../test/lmu-files.ts';

type Row = {
    bestLap?: number | null;
    entryId: string;
    finishPosition?: number | null;
    finishStatus: string;
    raceBestLap?: number | null;
};

type TestRequest = {
    body?: object;
    email: string;
    method: string;
    path?: string;
};

describe('round result routes', () => {
    let fixture: TestDatabase;
    let a: string;
    let b: string;
    let c: string;
    let path: string;
    let roundId: string;
    let seasonId: string;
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
                { leagueId, role: 'manager', userId: 'member' },
                { leagueId, role: 'steward', userId: 'driver' },
            ])
            .execute();

        const season = await fixture.db
            .insertInto('season')
            .values({
                fastestLapBonus: 1,
                leagueId,
                name: '2026',
                platform: 'iracing',
                pointsScheme: [25, 18, 15],
                poleBonus: 3,
            })
            .returning('seasonId')
            .executeTakeFirstOrThrow();

        seasonId = season.seasonId;

        const round = await fixture.db
            .insertInto('round')
            .values({ ordinal: 1, seasonId, track: 'Spa' })
            .returning('roundId')
            .executeTakeFirstOrThrow();

        roundId = round.roundId;
        path = `/api/rounds/${roundId}/results`;

        [a, b, c] = await insertEntries(seasonId, ['301', '302', '303']);

        const { app, auth } = createTestApp(fixture.db);

        request = async ({ body, email, method, path: requestPath = path }) => {
            const cookie = await signIn(auth, email);

            return app.request(requestPath, {
                body: JSON.stringify(body),
                headers: { 'content-type': 'application/json', cookie },
                method,
            });
        };
    });

    afterEach(async () => {
        await fixture.destroy();
    });

    async function insertEntries(entrySeasonId: string, simIds: string[]) {
        const drivers = await fixture.db
            .insertInto('driver')
            .values(simIds.map(simId => ({ displayName: simId, platform: 'iracing', simId })))
            .returning('driverId')
            .execute();

        const entries = await fixture.db
            .insertInto('entry')
            .values(
                drivers.map((driver, index) => ({
                    carNumber: index + 1,
                    driverId: driver.driverId,
                    platform: 'iracing',
                    seasonId: entrySeasonId,
                    status: 'confirmed',
                })),
            )
            .returning('entryId')
            .execute();

        return entries.map(entry => entry.entryId);
    }

    async function save(rows: Row[], email = 'member@example.test') {
        return request({
            body: {
                results: rows.map(row => ({
                    bestLap: null,
                    finishPosition: null,
                    lapsCompleted: 10,
                    qualiLaps: 3,
                    raceBestLap: null,
                    raceTime: null,
                    ...row,
                })),
                source: 'manual',
            },
            email,
            method: 'PUT',
        });
    }

    async function auditEntries() {
        return fixture.db
            .selectFrom('auditEntry')
            .select(['action', 'actorRole', 'changes', 'targetType'])
            .execute();
    }

    async function withdraw(entryId: string) {
        await fixture.db
            .updateTable('entry')
            .set({ status: 'withdrawn' })
            .where('entryId', '=', entryId)
            .execute();
    }

    async function insertRound(ordinal: number) {
        const round = await fixture.db
            .insertInto('round')
            .values({ ordinal, seasonId, track: 'Monza' })
            .returning('roundId')
            .executeTakeFirstOrThrow();

        return round.roundId;
    }

    async function insertResults(
        resultRoundId: string,
        rows: { entryId: string; finishPosition: number | null; positionPoints: number }[],
    ) {
        await fixture.db
            .insertInto('result')
            .values(
                rows.map(row => ({
                    entryId: row.entryId,
                    finishPosition: row.finishPosition,
                    finishStatus: row.finishPosition === null ? 'dnf' : 'classified',
                    positionPoints: row.positionPoints,
                    roundId: resultRoundId,
                    seasonId,
                })),
            )
            .execute();
    }

    async function standings() {
        const response = await request({
            email: 'driver@example.test',
            method: 'GET',
            path: `/api/seasons/${seasonId}/standings`,
        });
        const body = await response.json();

        return standingListSchema.parse(body).standings;
    }

    describe('PUT /api/rounds/:roundId/results', () => {
        it('should save results with computed points and record one audit entry', async () => {
            const response = await save([
                {
                    bestLap: 90_000,
                    entryId: a,
                    finishPosition: 1,
                    finishStatus: 'classified',
                    raceBestLap: 91_000,
                },
                {
                    bestLap: 89_000,
                    entryId: b,
                    finishPosition: 2,
                    finishStatus: 'classified',
                    raceBestLap: 90_500,
                },
                { entryId: c, finishStatus: 'dnf' },
            ]);
            const body = await response.json();

            const audit = await auditEntries();

            expect(response.status).toBe(200);
            expect(resultListSchema.parse(body).results).toMatchObject([
                {
                    entryId: a,
                    fastestLapPoints: 0,
                    polePoints: 0,
                    positionPoints: 25,
                    totalPoints: 25,
                },
                {
                    entryId: b,
                    fastestLapPoints: 1,
                    polePoints: 3,
                    positionPoints: 18,
                    totalPoints: 22,
                },
                {
                    entryId: c,
                    fastestLapPoints: 0,
                    polePoints: 0,
                    positionPoints: 0,
                    totalPoints: 0,
                },
            ]);
            expect(audit).toMatchObject([
                { action: 'update', actorRole: 'manager', targetType: 'round' },
            ]);
            expect(audit[0].changes).toMatchObject([
                { entryId: a, field: 'result', from: null },
                { entryId: b, field: 'result', from: null },
                { entryId: c, field: 'result', from: null },
            ]);
        });

        it('should give the pole bonus to every entry tied on the lowest qualifying lap', async () => {
            const response = await save([
                { bestLap: 89_000, entryId: a, finishPosition: 1, finishStatus: 'classified' },
                { bestLap: 89_000, entryId: b, finishPosition: 2, finishStatus: 'classified' },
                { bestLap: 89_001, entryId: c, finishPosition: 3, finishStatus: 'classified' },
            ]);
            const body = await response.json();

            expect(resultListSchema.parse(body).results).toMatchObject([
                { entryId: a, polePoints: 3 },
                { entryId: b, polePoints: 3 },
                { entryId: c, polePoints: 0 },
            ]);
        });

        it('should give the fastest-lap bonus only to classified entries', async () => {
            const response = await save([
                { entryId: a, finishPosition: 1, finishStatus: 'classified', raceBestLap: 91_000 },
                { entryId: b, finishPosition: 2, finishStatus: 'classified', raceBestLap: 90_500 },
                { entryId: c, finishStatus: 'dnf', raceBestLap: 80_000 },
            ]);
            const body = await response.json();

            expect(resultListSchema.parse(body).results).toMatchObject([
                { entryId: a, fastestLapPoints: 0 },
                { entryId: b, fastestLapPoints: 1 },
                { entryId: c, fastestLapPoints: 0 },
            ]);
        });

        it('should give no position points past the end of the ladder', async () => {
            await fixture.db
                .updateTable('season')
                .set({ pointsScheme: [25] })
                .execute();

            const response = await save([
                { entryId: a, finishPosition: 1, finishStatus: 'classified' },
                { entryId: b, finishPosition: 2, finishStatus: 'classified' },
            ]);
            const body = await response.json();

            expect(resultListSchema.parse(body).results).toMatchObject([
                { entryId: a, positionPoints: 25 },
                { entryId: b, positionPoints: 0 },
            ]);
        });

        it('should swap finish positions and record the changed fields', async () => {
            await save([
                { entryId: a, finishPosition: 1, finishStatus: 'classified' },
                { entryId: b, finishPosition: 2, finishStatus: 'classified' },
            ]);

            const response = await save([
                { entryId: a, finishPosition: 2, finishStatus: 'classified' },
                { entryId: b, finishPosition: 1, finishStatus: 'classified' },
            ]);
            const body = await response.json();

            const audit = await auditEntries();

            expect(resultListSchema.parse(body).results).toMatchObject([
                { entryId: b, positionPoints: 25 },
                { entryId: a, positionPoints: 18 },
            ]);
            expect(audit[1].changes).toStrictEqual([
                { entryId: a, field: 'finishPosition', from: 1, to: 2 },
                { entryId: b, field: 'finishPosition', from: 2, to: 1 },
            ]);
        });

        it('should delete rows left out of a later save and record them', async () => {
            await save([
                { entryId: a, finishPosition: 1, finishStatus: 'classified' },
                { entryId: c, finishStatus: 'dnf' },
            ]);

            const response = await save([
                { entryId: a, finishPosition: 1, finishStatus: 'classified' },
            ]);
            const body = await response.json();

            const audit = await auditEntries();

            expect(resultListSchema.parse(body).results).toMatchObject([{ entryId: a }]);
            expect(audit[1].changes).toMatchObject([{ entryId: c, field: 'result', to: null }]);
        });

        it.each([
            ['an empty list', () => []],
            [
                'a repeated entry',
                () => [
                    { entryId: a, finishStatus: 'dnf' },
                    { entryId: a, finishStatus: 'dns' },
                ],
            ],
            [
                'a duplicate position',
                () => [
                    { entryId: a, finishPosition: 1, finishStatus: 'classified' },
                    { entryId: b, finishPosition: 1, finishStatus: 'classified' },
                ],
            ],
            [
                'a gap in positions',
                () => [
                    { entryId: a, finishPosition: 1, finishStatus: 'classified' },
                    { entryId: b, finishPosition: 3, finishStatus: 'classified' },
                ],
            ],
            ['a position on a DNF', () => [{ entryId: a, finishPosition: 1, finishStatus: 'dnf' }]],
            [
                'a classified entry without a position',
                () => [{ entryId: a, finishStatus: 'classified' }],
            ],
        ])('should respond 400 to %s and record nothing', async (_name, rows: () => Row[]) => {
            const response = await save(rows());

            const audit = await auditEntries();

            expect(response.status).toBe(400);
            expect(audit).toStrictEqual([]);
        });

        it('should respond 409 to a withdrawn entry with no row in the round', async () => {
            await withdraw(c);

            const response = await save([{ entryId: c, finishStatus: 'dnf' }]);

            const audit = await auditEntries();

            expect(response.status).toBe(409);
            expect(audit).toStrictEqual([]);
        });

        it('should respond 409 to an entry from another season', async () => {
            const { leagueId } = await fixture.db
                .selectFrom('season')
                .select('leagueId')
                .executeTakeFirstOrThrow();
            const { seasonId: otherSeasonId } = await fixture.db
                .insertInto('season')
                .values({ leagueId, name: '2027', platform: 'iracing', pointsScheme: [25] })
                .returning('seasonId')
                .executeTakeFirstOrThrow();
            const [otherEntry] = await insertEntries(otherSeasonId, ['sim-other']);

            const response = await save([{ entryId: otherEntry, finishStatus: 'dnf' }]);

            expect(response.status).toBe(409);
        });

        it('should save a round again after a driver in it withdrew', async () => {
            await save([
                { entryId: a, finishPosition: 1, finishStatus: 'classified' },
                { entryId: c, finishStatus: 'dnf' },
            ]);
            await withdraw(c);

            const response = await save([
                { entryId: a, finishPosition: 1, finishStatus: 'classified' },
                { entryId: c, finishStatus: 'dsq' },
            ]);

            expect(response.status).toBe(200);
        });

        it('should respond 403 to a steward and record nothing', async () => {
            const response = await save(
                [{ entryId: a, finishStatus: 'dnf' }],
                'driver@example.test',
            );

            const audit = await auditEntries();

            expect(response.status).toBe(403);
            expect(audit).toStrictEqual([]);
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const response = await save(
                [{ entryId: a, finishStatus: 'dnf' }],
                'global-admin@example.test',
            );

            expect(response.status).toBe(404);
        });

        it('should respond 404 for a round that does not exist', async () => {
            const response = await request({
                body: {
                    results: [
                        {
                            bestLap: null,
                            entryId: a,
                            finishPosition: null,
                            finishStatus: 'dnf',
                            lapsCompleted: 0,
                            qualiLaps: 0,
                            raceBestLap: null,
                            raceTime: null,
                        },
                    ],
                    source: 'manual',
                },
                email: 'member@example.test',
                method: 'PUT',
                path: '/api/rounds/999999/results',
            });

            expect(response.status).toBe(404);
        });
    });

    describe('GET /api/rounds/:roundId/results', () => {
        it('should list results by position, then status, then car number', async () => {
            await save([
                { entryId: a, finishStatus: 'dns' },
                { entryId: b, finishPosition: 1, finishStatus: 'classified' },
                { entryId: c, finishStatus: 'dnf' },
            ]);

            const response = await request({ email: 'driver@example.test', method: 'GET' });
            const body = await response.json();

            expect(response.status).toBe(200);
            expect(resultListSchema.parse(body).results).toMatchObject([
                { carNumber: 2, displayName: '302', entryId: b, source: 'manual' },
                { carNumber: 3, entryId: c },
                { carNumber: 1, entryId: a },
            ]);
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const response = await request({ email: 'global-admin@example.test', method: 'GET' });

            expect(response.status).toBe(404);
        });

        it('should respond 404 for a round that does not exist', async () => {
            const response = await request({
                email: 'member@example.test',
                method: 'GET',
                path: '/api/rounds/999999/results',
            });

            expect(response.status).toBe(404);
        });
    });

    describe('DELETE /api/rounds/:roundId/results', () => {
        it('should clear every row with one audit entry and unlock the season', async () => {
            await save([
                { entryId: a, finishPosition: 1, finishStatus: 'classified' },
                { entryId: b, finishStatus: 'dnf' },
            ]);

            const response = await request({ email: 'member@example.test', method: 'DELETE' });

            const rows = await fixture.db.selectFrom('result').select('entryId').execute();
            const audit = await auditEntries();
            const seasonResponse = await request({
                email: 'member@example.test',
                method: 'GET',
                path: `/api/seasons/${seasonId}`,
            });
            const season = await seasonResponse.json();

            expect(response.status).toBe(204);
            expect(rows).toStrictEqual([]);
            expect(audit[1]).toMatchObject({
                action: 'delete',
                actorRole: 'manager',
                targetType: 'round',
            });
            expect(audit[1].changes).toHaveLength(2);
            expect(audit[1].changes).toStrictEqual(
                expect.arrayContaining([
                    expect.objectContaining({ entryId: a, field: 'result', to: null }),
                    expect.objectContaining({ entryId: b, field: 'result', to: null }),
                ]),
            );
            expect(season).toMatchObject({ hasResults: false });
        });

        it('should record nothing for a round with no results', async () => {
            const response = await request({ email: 'member@example.test', method: 'DELETE' });

            const audit = await auditEntries();

            expect(response.status).toBe(204);
            expect(audit).toStrictEqual([]);
        });

        it('should respond 403 to a steward and keep the results', async () => {
            await save([{ entryId: a, finishStatus: 'dnf' }]);

            const response = await request({ email: 'driver@example.test', method: 'DELETE' });

            const rows = await fixture.db.selectFrom('result').select('entryId').execute();

            expect(response.status).toBe(403);
            expect(rows).toStrictEqual([{ entryId: a }]);
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const response = await request({
                email: 'global-admin@example.test',
                method: 'DELETE',
            });

            expect(response.status).toBe(404);
        });
    });

    describe('POST /api/rounds/:roundId/results/import', () => {
        let accEntries: string[];
        let importRoundId: string;
        let upload: (session: string, text: string, email?: string) => Promise<Response>;

        async function insertLmuRound() {
            const { leagueId } = await fixture.db
                .selectFrom('season')
                .select('leagueId')
                .executeTakeFirstOrThrow();

            const lmuSeason = await fixture.db
                .insertInto('season')
                .values({
                    leagueId,
                    name: '2026 LMU',
                    platform: 'lmu',
                    pointsScheme: [25, 18, 15],
                })
                .returning('seasonId')
                .executeTakeFirstOrThrow();

            const lmuRound = await fixture.db
                .insertInto('round')
                .values({ ordinal: 1, seasonId: lmuSeason.seasonId, track: 'Le Mans' })
                .returning('roundId')
                .executeTakeFirstOrThrow();

            importRoundId = lmuRound.roundId;

            const drivers = await fixture.db
                .insertInto('driver')
                .values(
                    ['501', '502'].map(simId => ({
                        displayName: `Driver ${simId}`,
                        platform: 'lmu',
                        simId,
                    })),
                )
                .returning('driverId')
                .execute();

            const entries = await fixture.db
                .insertInto('entry')
                .values(
                    drivers.map((driver, index) => ({
                        carNumber: index + 1,
                        driverId: driver.driverId,
                        platform: 'lmu',
                        seasonId: lmuSeason.seasonId,
                        status: 'confirmed',
                    })),
                )
                .returning('entryId')
                .execute();

            return entries.map(entry => entry.entryId);
        }

        beforeEach(async () => {
            const { leagueId } = await fixture.db
                .selectFrom('season')
                .select('leagueId')
                .executeTakeFirstOrThrow();

            const accSeason = await fixture.db
                .insertInto('season')
                .values({
                    leagueId,
                    name: '2026 ACC',
                    platform: 'acc',
                    pointsScheme: [25, 18, 15],
                })
                .returning('seasonId')
                .executeTakeFirstOrThrow();

            const accRound = await fixture.db
                .insertInto('round')
                .values({ ordinal: 1, seasonId: accSeason.seasonId, track: 'Spa' })
                .returning('roundId')
                .executeTakeFirstOrThrow();

            importRoundId = accRound.roundId;

            const drivers = await fixture.db
                .insertInto('driver')
                .values(
                    ['1001', '1002', '1003'].map(simId => ({
                        displayName: `Driver ${simId}`,
                        platform: 'acc',
                        simId,
                    })),
                )
                .returning('driverId')
                .execute();

            const entries = await fixture.db
                .insertInto('entry')
                .values(
                    drivers.map((driver, index) => ({
                        carNumber: index + 1,
                        driverId: driver.driverId,
                        platform: 'acc',
                        seasonId: accSeason.seasonId,
                        status: 'confirmed',
                    })),
                )
                .returning('entryId')
                .execute();

            accEntries = entries.map(entry => entry.entryId);

            const { app, auth } = createTestApp(fixture.db);

            upload = async (session, text, email = 'member@example.test') => {
                const cookie = await signIn(auth, email);
                const form = new FormData();

                form.set('file', new File([text], 'results.json'));
                form.set('session', session);

                return app.request(`/api/rounds/${importRoundId}/results/import`, {
                    body: form,
                    headers: {
                        cookie,
                        origin: 'http://localhost:5173',
                    },
                    method: 'POST',
                });
            };
        });

        it('should draft a race, number and time only classified cars, and list unknown cars', async () => {
            const text = accFile('R', [
                {
                    bestLap: 90_000,
                    carNumber: 1,
                    laps: 20,
                    steamIds: ['1001'],
                    totalTime: 1_800_000,
                },
                {
                    bestLap: 92_000,
                    carNumber: 2,
                    laps: 10,
                    steamIds: ['1002'],
                    totalTime: 1_000_000,
                },
                {
                    bestLap: 91_000,
                    carNumber: 3,
                    laps: 19,
                    steamIds: ['1003'],
                    totalTime: 1_805_000,
                },
                { carNumber: 99, laps: 20, steamIds: ['9999'], totalTime: 1_790_000 },
            ]);

            const response = await upload('race', text);
            const body = await response.json();

            const rows = await fixture.db.selectFrom('result').select('entryId').execute();

            expect(response.status).toBe(200);
            expect(importResponseSchema.parse(body)).toStrictEqual({
                draft: [
                    {
                        bestLap: null,
                        entryId: accEntries[0],
                        finishPosition: 1,
                        finishStatus: 'classified',
                        lapsCompleted: 20,
                        qualiLaps: 0,
                        raceBestLap: 90_000,
                        raceTime: 1_800_000,
                    },
                    {
                        bestLap: null,
                        entryId: accEntries[1],
                        finishPosition: null,
                        finishStatus: 'dnf',
                        lapsCompleted: 10,
                        qualiLaps: 0,
                        raceBestLap: 92_000,
                        raceTime: null,
                    },
                    {
                        bestLap: null,
                        entryId: accEntries[2],
                        finishPosition: 2,
                        finishStatus: 'classified',
                        lapsCompleted: 19,
                        qualiLaps: 0,
                        raceBestLap: 91_000,
                        raceTime: 1_805_000,
                    },
                ],
                unmatched: [{ carNumber: 99, name: 'Driver 9999', simIds: ['9999'] }],
            });
            expect(rows).toStrictEqual([]);
        });

        it('should draft qualifying laps with the race columns empty', async () => {
            const text = accFile('Q', [
                { bestLap: 89_500, carNumber: 1, laps: 6, steamIds: ['1001'] },
            ]);

            const response = await upload('qualifying', text);
            const body = await response.json();

            expect(importResponseSchema.parse(body).draft).toStrictEqual([
                {
                    bestLap: 89_500,
                    entryId: accEntries[0],
                    finishPosition: null,
                    finishStatus: 'dns',
                    lapsCompleted: 0,
                    qualiLaps: 6,
                    raceBestLap: null,
                    raceTime: null,
                },
            ]);
        });

        it('should match a shared car by any of its drivers', async () => {
            const text = accFile('Q', [
                { bestLap: 89_500, carNumber: 1, laps: 6, steamIds: ['5555', '1002'] },
            ]);

            const response = await upload('qualifying', text);
            const body = await response.json();

            expect(importResponseSchema.parse(body).draft).toMatchObject([
                { entryId: accEntries[1] },
            ]);
        });

        it('should list a withdrawn entry as unmatched', async () => {
            await withdraw(accEntries[0]);

            const text = accFile('Q', [
                { bestLap: 89_500, carNumber: 1, laps: 6, steamIds: ['1001'] },
            ]);

            const response = await upload('qualifying', text);
            const body = await response.json();

            expect(importResponseSchema.parse(body)).toMatchObject({
                draft: [],
                unmatched: [{ simIds: ['1001'] }],
            });
        });

        it('should match LMU drivers by SteamID, or by car number when the file has none', async () => {
            const lmuEntries = await insertLmuRound();
            const text = lmuFile('Race', [
                {
                    carNumber: '88',
                    finishStatus: 'Finished Normally',
                    finishTime: '1800.5',
                    laps: 20,
                    position: 1,
                    steamId: '501',
                },
                {
                    carNumber: '02',
                    finishStatus: 'Finished Normally',
                    finishTime: '1801',
                    laps: 20,
                    position: 2,
                },
                {
                    carNumber: '2',
                    finishStatus: 'Finished Normally',
                    finishTime: '1802',
                    laps: 20,
                    position: 3,
                    steamId: '999',
                },
            ]);

            const response = await upload('race', text);
            const body = await response.json();

            expect(response.status).toBe(200);
            expect(importResponseSchema.parse(body)).toMatchObject({
                draft: [
                    { entryId: lmuEntries[0], finishPosition: 1, raceTime: 1_800_500 },
                    { entryId: lmuEntries[1], finishPosition: 2, raceTime: 1_801_000 },
                ],
                unmatched: [{ carNumber: 2, simIds: ['999'] }],
            });
        });

        it('should respond 400 to a qualifying file uploaded as a race', async () => {
            const response = await upload('race', accFile('Q', []));
            const body = await response.json();

            expect(response.status).toBe(400);
            expect(body).toStrictEqual({ error: "This isn't a race file" });
        });

        it('should draft an iRacing race that saves without race times', async () => {
            const text = iracingFile(0, [
                { carNumber: '2', custId: 302, finishPosition: 1, laps: 20 },
                { carNumber: '1', custId: 301, finishPosition: 0, laps: 20 },
            ]);
            importRoundId = roundId;

            const draftResponse = await upload('race', text);
            const draftBody = await draftResponse.json();
            const { draft } = importResponseSchema.parse(draftBody);

            const saveResponse = await request({
                body: { results: draft, source: 'import' },
                email: 'member@example.test',
                method: 'PUT',
            });

            expect(draftResponse.status).toBe(200);
            expect(draft).toMatchObject([
                { entryId: a, finishPosition: 1, raceTime: null },
                { entryId: b, finishPosition: 2, raceTime: null },
            ]);
            expect(saveResponse.status).toBe(200);
        });

        it('should respond 413 to a file over the size limit', async () => {
            const text = 'x'.repeat(5 * 1024 * 1024 + 1);

            const response = await upload('race', text);

            expect(response.status).toBe(413);
        });

        it('should respond 403 to a steward', async () => {
            const response = await upload('race', accFile('R', []), 'driver@example.test');

            expect(response.status).toBe(403);
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const response = await upload('race', accFile('R', []), 'global-admin@example.test');

            expect(response.status).toBe(404);
        });
    });

    describe('GET /api/seasons/:seasonId/standings', () => {
        it('should score a missed round as 0 and drop it', async () => {
            await fixture.db.updateTable('season').set({ dropWorst: 1 }).execute();
            const secondRoundId = await insertRound(2);
            await insertResults(roundId, [
                { entryId: a, finishPosition: 1, positionPoints: 25 },
                { entryId: b, finishPosition: 2, positionPoints: 18 },
            ]);
            await insertResults(secondRoundId, [
                { entryId: a, finishPosition: 1, positionPoints: 25 },
            ]);

            const result = await standings();

            expect(result).toMatchObject([
                { carNumber: 1, displayName: '301', entryId: a, place: 1, points: 25 },
                { entryId: b, place: 2, points: 18 },
                { entryId: c, place: 3, points: 0 },
            ]);
        });

        it('should drop nothing until more than dropWorst rounds have results', async () => {
            await fixture.db.updateTable('season').set({ dropWorst: 2 }).execute();
            const secondRoundId = await insertRound(2);
            const thirdRoundId = await insertRound(3);
            await insertResults(roundId, [{ entryId: a, finishPosition: 1, positionPoints: 25 }]);
            await insertResults(secondRoundId, [
                { entryId: a, finishPosition: 2, positionPoints: 18 },
            ]);

            const twoRounds = await standings();

            await insertResults(thirdRoundId, [
                { entryId: a, finishPosition: 3, positionPoints: 15 },
            ]);

            const threeRounds = await standings();

            expect(twoRounds[0]).toMatchObject({ entryId: a, points: 43 });
            expect(threeRounds[0]).toMatchObject({ entryId: a, points: 25 });
        });

        it('should break a points tie by countback and share a place when still tied', async () => {
            const secondRoundId = await insertRound(2);
            await insertResults(roundId, [
                { entryId: a, finishPosition: 1, positionPoints: 20 },
                { entryId: b, finishPosition: 2, positionPoints: 20 },
                { entryId: c, finishPosition: 3, positionPoints: 20 },
            ]);
            await insertResults(secondRoundId, [
                { entryId: a, finishPosition: 3, positionPoints: 20 },
                { entryId: b, finishPosition: 2, positionPoints: 20 },
                { entryId: c, finishPosition: 1, positionPoints: 20 },
            ]);

            const result = await standings();

            expect(result).toMatchObject([
                { place: 1, points: 40 },
                { place: 1, points: 40 },
                { entryId: b, place: 3, points: 40 },
            ]);
        });

        it('should list a withdrawn entry with a result and leave out one without', async () => {
            await insertResults(roundId, [{ entryId: b, finishPosition: 1, positionPoints: 25 }]);
            await withdraw(b);
            await withdraw(c);

            const result = await standings();

            expect(result).toMatchObject([
                { entryId: b, place: 1, points: 25 },
                { entryId: a, place: 2, points: 0 },
            ]);
            expect(result).toHaveLength(2);
        });

        it('should respond 404 to a global admin who is not a member', async () => {
            const response = await request({
                email: 'global-admin@example.test',
                method: 'GET',
                path: `/api/seasons/${seasonId}/standings`,
            });

            expect(response.status).toBe(404);
        });
    });
});
