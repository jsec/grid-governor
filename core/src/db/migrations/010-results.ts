import { type Kysely, sql } from 'kysely';

export async function down(db: Kysely<unknown>) {
    await db.schema
        .alterTable('result')
        .dropConstraint('result_round_id_finish_position_key')
        .execute();

    await db.schema.alterTable('result').dropColumn('quali_status').execute();

    await db.schema.alterTable('result').dropColumn('race_best_lap').execute();

    await db.schema.alterTable('result').dropConstraint('result_best_lap_check').execute();

    await db.schema.alterTable('result').dropConstraint('result_race_time_check').execute();

    await sql`
        alter table result
            alter column best_lap type interval using make_interval(secs => best_lap / 1000.0),
            alter column race_time type interval using make_interval(secs => race_time / 1000.0)
    `.execute(db);

    await db.schema.alterTable('result').addColumn('best_lap_set_at', 'timestamptz').execute();

    await db.schema
        .alterTable('result')
        .addCheckConstraint(
            'result_best_lap_pair',
            sql`(best_lap is null) = (best_lap_set_at is null)`,
        )
        .execute();

    await db.schema
        .alterTable('result')
        .addCheckConstraint(
            'result_classified_has_time',
            sql`(finish_status = 'classified') = (race_time is not null)`,
        )
        .execute();

    await addQualiStatus(db);
}

export async function up(db: Kysely<unknown>) {
    await db.schema.alterTable('result').dropColumn('quali_status').execute();

    await db.schema.alterTable('result').dropConstraint('result_best_lap_pair').execute();

    await db.schema.alterTable('result').dropConstraint('result_classified_has_time').execute();

    await db.schema.alterTable('result').dropColumn('best_lap_set_at').execute();

    await sql`
        alter table result
            alter column best_lap type integer using (extract(epoch from best_lap) * 1000)::integer,
            alter column race_time type integer using (extract(epoch from race_time) * 1000)::integer
    `.execute(db);

    await db.schema
        .alterTable('result')
        .addCheckConstraint('result_best_lap_check', sql`best_lap > 0`)
        .execute();

    await db.schema
        .alterTable('result')
        .addCheckConstraint('result_race_time_check', sql`race_time > 0`)
        .execute();

    await db.schema
        .alterTable('result')
        .addColumn('race_best_lap', 'integer', column => column.check(sql`race_best_lap > 0`))
        .execute();

    await addQualiStatus(db);

    await db.schema
        .alterTable('result')
        .addUniqueConstraint(
            'result_round_id_finish_position_key',
            ['round_id', 'finish_position'],
            constraint => constraint.deferrable().initiallyDeferred(),
        )
        .execute();
}

async function addQualiStatus(db: Kysely<unknown>) {
    await db.schema
        .alterTable('result')
        .addColumn('quali_status', 'text', column =>
            column.generatedAlwaysAs(
                sql`
                  case when best_lap is not null then 'set'
                       when quali_laps > 0 then 'no_time'
                       else 'no_show' end
                `,
            ),
        )
        .execute();
}
