import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestDatabase, type TestDatabase } from '../testing/database.ts';

describe('result columns', () => {
    let fixture: TestDatabase;
    let firstEntryId: string;
    let roundId: string;
    let secondEntryId: string;
    let seasonId: string;

    beforeEach(async () => {
        fixture = await createTestDatabase();

        await fixture.db
            .insertInto('organization')
            .values({
                banLengthRounds: 3,
                id: 'grid-club',
                name: 'Grid Club',
                slug: 'grid-club',
                suspensionThresholdPoints: 12,
            })
            .execute();

        const { leagueId } = await fixture.db
            .insertInto('league')
            .values({ name: 'Sunday Cup', organizationId: 'grid-club' })
            .returning('leagueId')
            .executeTakeFirstOrThrow();

        const season = await fixture.db
            .insertInto('season')
            .values({
                leagueId,
                name: '2026',
                platform: 'iracing',
                pointsScheme: [25, 18],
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

        const drivers = await fixture.db
            .insertInto('driver')
            .values([
                { displayName: 'Dee Driver', platform: 'iracing', simId: 'sim-1' },
                { displayName: 'Max Driver', platform: 'iracing', simId: 'sim-2' },
            ])
            .returning('driverId')
            .execute();

        const entries = await fixture.db
            .insertInto('entry')
            .values(
                drivers.map((driver, index) => ({
                    carNumber: index + 1,
                    driverId: driver.driverId,
                    platform: 'iracing',
                    seasonId,
                    status: 'confirmed',
                })),
            )
            .returning('entryId')
            .execute();

        [{ entryId: firstEntryId }, { entryId: secondEntryId }] = entries;
    });

    afterEach(async () => {
        await fixture.destroy();
    });

    async function insertClassified(entryId: string, finishPosition: number) {
        await fixture.db
            .insertInto('result')
            .values({
                entryId,
                finishPosition,
                finishStatus: 'classified',
                roundId,
                seasonId,
            })
            .execute();
    }

    it('should reject two rows in a round with the same finish position', async () => {
        await insertClassified(firstEntryId, 1);

        const insert = insertClassified(secondEntryId, 1);

        await expect(insert).rejects.toThrow(/result_round_id_finish_position_key/);
    });

    it('should swap two finish positions in one transaction', async () => {
        await insertClassified(firstEntryId, 1);
        await insertClassified(secondEntryId, 2);

        await fixture.db.transaction().execute(async tx => {
            await tx
                .updateTable('result')
                .set({ finishPosition: 2 })
                .where('entryId', '=', firstEntryId)
                .execute();

            await tx
                .updateTable('result')
                .set({ finishPosition: 1 })
                .where('entryId', '=', secondEntryId)
                .execute();
        });

        const results = await fixture.db
            .selectFrom('result')
            .select(['entryId', 'finishPosition'])
            .orderBy('finishPosition')
            .execute();

        expect(results).toStrictEqual([
            { entryId: secondEntryId, finishPosition: 1 },
            { entryId: firstEntryId, finishPosition: 2 },
        ]);
    });

    it('should accept a classified row with no race time', async () => {
        await insertClassified(firstEntryId, 1);

        const result = await fixture.db
            .selectFrom('result')
            .select('raceTime')
            .executeTakeFirstOrThrow();

        expect(result).toStrictEqual({ raceTime: null });
    });

    it('should store lap times as whole milliseconds', async () => {
        await fixture.db
            .insertInto('result')
            .values({
                bestLap: 83_456,
                entryId: firstEntryId,
                raceBestLap: 84_001,
                roundId,
                seasonId,
            })
            .execute();

        const result = await fixture.db
            .selectFrom('result')
            .select(['bestLap', 'qualiStatus', 'raceBestLap'])
            .executeTakeFirstOrThrow();

        expect(result).toStrictEqual({ bestLap: 83_456, qualiStatus: 'set', raceBestLap: 84_001 });
    });

    it('should reject a lap time of 0', async () => {
        const insert = fixture.db
            .insertInto('result')
            .values({ bestLap: 0, entryId: firstEntryId, roundId, seasonId })
            .execute();

        await expect(insert).rejects.toThrow(/result_best_lap_check/);
    });
});
