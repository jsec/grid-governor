import type { DB } from '@grid-governor/core/db/types';
import type { ImportSession, ResultInput } from '@grid-governor/core/schemas';

import { HTTPException } from 'hono/http-exception';
import { type Kysely, sql } from 'kysely';
import { isDeepStrictEqual } from 'node:util';

import { type Actor, listChanges, recordAudit } from '../audit.ts';
import { parseAccFile } from './import/acc.ts';
import { parseLmuFile } from './import/lmu.ts';

const resultFields = [
    'bestLap',
    'finishPosition',
    'finishStatus',
    'lapsCompleted',
    'qualiLaps',
    'raceBestLap',
    'raceTime',
] as const;

type ResultClear = {
    actor: Actor;
    roundId: string;
};

type ResultSave = {
    actor: Actor;
    input: ResultInput;
    roundId: string;
};

type DraftResult = {
    roundId: string;
    session: ImportSession;
    text: string;
};

type Standing = {
    carNumber: number;
    countback: number[];
    displayName: string;
    entryId: string;
    points: number;
};

export const listResults = async (db: Kysely<DB>, roundId: string) =>
    db
        .selectFrom('result')
        .innerJoin('entry', 'entry.entryId', 'result.entryId')
        .innerJoin('driver', 'driver.driverId', 'entry.driverId')
        .select([
            'driver.displayName',
            'entry.carNumber',
            'result.bestLap',
            'result.editedAt',
            'result.entryId',
            'result.fastestLapPoints',
            'result.finishPosition',
            'result.finishStatus',
            'result.lapsCompleted',
            'result.polePoints',
            'result.positionPoints',
            'result.qualiLaps',
            'result.raceBestLap',
            'result.raceTime',
            'result.source',
            'result.totalPoints',
        ])
        .where('result.roundId', '=', roundId)
        .orderBy('result.finishPosition')
        .orderBy('result.finishStatus')
        .orderBy('entry.carNumber')
        .execute();

export const saveResults = async (tx: Kysely<DB>, { actor, input, roundId }: ResultSave) => {
    const round = await tx
        .selectFrom('round')
        .select('seasonId')
        .where('roundId', '=', roundId)
        .executeTakeFirstOrThrow();

    const entryIds = input.results.map(row => row.entryId);

    const allowedEntries = await tx
        .selectFrom('entry')
        .select('entry.entryId')
        .where('entry.seasonId', '=', round.seasonId)
        .where('entry.entryId', 'in', entryIds)
        .where(eb =>
            eb.or([
                eb('entry.status', '=', 'confirmed'),
                eb.exists(
                    eb
                        .selectFrom('result')
                        .select('result.entryId')
                        .whereRef('result.entryId', '=', 'entry.entryId')
                        .where('result.roundId', '=', roundId),
                ),
            ]),
        )
        .execute();

    if (allowedEntries.length !== input.results.length) {
        throw new HTTPException(409);
    }

    const current = await tx
        .selectFrom('result')
        .select(['entryId', ...resultFields])
        .where('roundId', '=', roundId)
        .execute();

    const editedAt = new Date();

    const rows = input.results.map(row => ({
        ...row,
        editedAt,
        editedBy: actor.userId,
        roundId,
        seasonId: round.seasonId,
        source: input.source,
    }));

    await tx
        .deleteFrom('result')
        .where('roundId', '=', roundId)
        .where('entryId', 'not in', entryIds)
        .execute();

    await tx
        .insertInto('result')
        .values(rows)
        .onConflict(oc =>
            oc.columns(['roundId', 'entryId']).doUpdateSet(eb => ({
                bestLap: eb.ref('excluded.bestLap'),
                editedAt: eb.ref('excluded.editedAt'),
                editedBy: eb.ref('excluded.editedBy'),
                finishPosition: eb.ref('excluded.finishPosition'),
                finishStatus: eb.ref('excluded.finishStatus'),
                lapsCompleted: eb.ref('excluded.lapsCompleted'),
                qualiLaps: eb.ref('excluded.qualiLaps'),
                raceBestLap: eb.ref('excluded.raceBestLap'),
                raceTime: eb.ref('excluded.raceTime'),
                source: eb.ref('excluded.source'),
            })),
        )
        .execute();

    await tx
        .updateTable('result')
        .from('season')
        .set({
            fastestLapPoints: sql`
                case when result.finish_status = 'classified' and result.race_best_lap = (
                    select min(race_best_lap) from result
                    where round_id = ${roundId} and finish_status = 'classified'
                ) then season.fastest_lap_bonus else 0 end
            `,
            polePoints: sql`
                case when result.best_lap = (
                    select min(best_lap) from result where round_id = ${roundId}
                ) then season.pole_bonus else 0 end
            `,
            positionPoints: sql`coalesce(season.points_scheme[result.finish_position], 0)`,
        })
        .whereRef('season.seasonId', '=', 'result.seasonId')
        .where('result.roundId', '=', roundId)
        .execute();

    const changes = [];

    for (const before of current) {
        if (!entryIds.includes(before.entryId)) {
            changes.push({
                entryId: before.entryId,
                field: 'result',
                from: before,
                to: null,
            });
        }
    }

    for (const row of input.results) {
        const before = current.find(result => result.entryId === row.entryId);

        if (before) {
            for (const change of listChanges(resultFields, before, row)) {
                changes.push({ entryId: row.entryId, ...change });
            }
        } else {
            changes.push({
                entryId: row.entryId,
                field: 'result',
                from: null,
                to: row,
            });
        }
    }

    await recordAudit(tx, {
        action: 'update',
        actor,
        changes,
        targetId: roundId,
        targetType: 'round',
    });

    return listResults(tx, roundId);
};

export const clearResults = async (tx: Kysely<DB>, { actor, roundId }: ResultClear) => {
    const deleted = await tx
        .deleteFrom('result')
        .where('roundId', '=', roundId)
        .returning(['entryId', ...resultFields])
        .execute();

    if (deleted.length === 0) {
        return;
    }

    const changes = deleted.map(row => ({
        entryId: row.entryId,
        field: 'result',
        from: row,
        to: null,
    }));

    await recordAudit(tx, {
        action: 'delete',
        actor,
        changes,
        targetId: roundId,
        targetType: 'round',
    });
};

export const listStandings = async (db: Kysely<DB>, seasonId: string) => {
    const season = await db
        .selectFrom('season')
        .select('dropWorst')
        .where('seasonId', '=', seasonId)
        .executeTakeFirstOrThrow();

    const entries = await db
        .selectFrom('entry')
        .innerJoin('driver', 'driver.driverId', 'entry.driverId')
        .select(['driver.displayName', 'entry.carNumber', 'entry.entryId'])
        .where('entry.seasonId', '=', seasonId)
        .where(eb =>
            eb.or([
                eb('entry.status', '=', 'confirmed'),
                eb.exists(
                    eb
                        .selectFrom('result')
                        .select('result.entryId')
                        .whereRef('result.entryId', '=', 'entry.entryId'),
                ),
            ]),
        )
        .execute();

    const results = await db
        .selectFrom('result')
        .select(['entryId', 'finishPosition', 'roundId', 'totalPoints'])
        .where('seasonId', '=', seasonId)
        .execute();

    const roundIds = [...new Set(results.map(result => result.roundId))];
    const positionCount = Math.max(0, ...results.map(result => result.finishPosition ?? 0));
    const droppedCount = roundIds.length > season.dropWorst ? season.dropWorst : 0;

    const standings = entries
        .map(entry => {
            const entryResults = results.filter(result => result.entryId === entry.entryId);

            const scores = roundIds
                .map(
                    roundId =>
                        entryResults.find(result => result.roundId === roundId)?.totalPoints ?? 0,
                )
                .toSorted((first, second) => first - second);

            const countback = Array.from(
                { length: positionCount },
                (_, index) =>
                    entryResults.filter(result => result.finishPosition === index + 1).length,
            );

            return {
                carNumber: entry.carNumber,
                countback,
                displayName: entry.displayName,
                entryId: entry.entryId,
                points: scores.slice(droppedCount).reduce((total, score) => total + score, 0),
            };
        })
        .toSorted(compareStandings);

    const placed = [];
    let place = 0;

    for (const [index, standing] of standings.entries()) {
        const previous = standings[index - 1];
        const isTied =
            previous?.points === standing.points &&
            isDeepStrictEqual(previous.countback, standing.countback);

        if (!isTied) {
            place = index + 1;
        }

        placed.push({
            carNumber: standing.carNumber,
            displayName: standing.displayName,
            entryId: standing.entryId,
            place,
            points: standing.points,
        });
    }

    return placed;
};

const compareStandings = (first: Standing, second: Standing) => {
    if (first.points !== second.points) {
        return second.points - first.points;
    }

    for (const [position, count] of first.countback.entries()) {
        const otherCount = second.countback[position];

        if (count !== otherCount) {
            return otherCount - count;
        }
    }

    return 0;
};

export const draftResults = async (db: Kysely<DB>, { roundId, session, text }: DraftResult) => {
    const round = await db
        .selectFrom('round')
        .innerJoin('season', 'season.seasonId', 'round.seasonId')
        .select(['season.platform', 'season.seasonId'])
        .where('round.roundId', '=', roundId)
        .executeTakeFirstOrThrow();

    let rows: ReturnType<typeof parseAccFile>;

    switch (round.platform) {
        case 'acc': {
            rows = parseAccFile(session, text);
            break;
        }
        case 'lmu': {
            rows = parseLmuFile(session, text);
            break;
        }
        default: {
            throw new HTTPException(400, {
                message: `Importing ${round.platform} files isn't implemented`,
            });
        }
    }

    const entries = await db
        .selectFrom('entry')
        .innerJoin('driver', 'driver.driverId', 'entry.driverId')
        .select(['driver.simId', 'entry.carNumber', 'entry.entryId'])
        .where('entry.seasonId', '=', round.seasonId)
        .where('entry.status', '=', 'confirmed')
        .execute();

    const draft: ResultInput['results'] = [];
    const unmatched = [];
    let position = 0;

    for (const row of rows) {
        const hasSimIds = row.simIds.length > 0;

        const entry = entries.find(
            candidate =>
                row.simIds.includes(candidate.simId) ||
                (!hasSimIds && candidate.carNumber === row.carNumber),
        );

        if (!entry) {
            unmatched.push({
                carNumber: row.carNumber,
                name: row.name,
                simIds: row.simIds,
            });

            continue;
        }

        if (session === 'qualifying') {
            draft.push({
                bestLap: row.bestLap,
                entryId: entry.entryId,
                finishPosition: null,
                finishStatus: 'dns',
                lapsCompleted: 0,
                qualiLaps: row.laps,
                raceBestLap: null,
                raceTime: null,
            });

            continue;
        }

        const isClassified = row.status === 'classified';

        if (isClassified) {
            position += 1;
        }

        draft.push({
            bestLap: null,
            entryId: entry.entryId,
            finishPosition: isClassified ? position : null,
            finishStatus: row.status,
            lapsCompleted: row.laps,
            qualiLaps: 0,
            raceBestLap: row.bestLap,
            raceTime: row.totalTime,
        });
    }

    return { draft, unmatched };
};
