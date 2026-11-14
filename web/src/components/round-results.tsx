import {
    type entrySchema,
    errorBodySchema,
    type FinishStatus,
    finishStatusSchema,
    type ResultInput,
    resultListSchema,
    type resultSchema,
} from '@grid-governor/core/schemas';
import {
    Alert,
    Button,
    Group,
    NativeSelect,
    NumberInput,
    Stack,
    Table,
    Text,
    TextInput,
    Title,
} from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HTTPError } from 'ky';
import { type SubmitEvent, useState } from 'react';
import { z } from 'zod';

import { api } from '../lib/api';
import { formatLapTime, lapTimeTextSchema } from '../lib/lap-time';
import { resultListQuery } from '../queries/results';
import { seasonQuery } from '../queries/seasons';

const STATUS_LABELS = {
    classified: 'Classified',
    dnf: 'DNF',
    dns: 'DNS',
    dsq: 'DSQ',
} satisfies Record<FinishStatus, string>;

const STATUS_OPTIONS = [
    { label: 'No result', value: '' },
    ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ label, value })),
];

const CLEAR_FAILED_MESSAGE = "The results couldn't be cleared.";
const CLEAR_QUESTION =
    "Clear every result in this round? Its points come off the standings, and it can't be undone.";
const CONFLICT_MESSAGE = 'Only confirmed entries can have results.';
const SAVE_FAILED_MESSAGE = "The results couldn't be saved.";

const statusOptionSchema = finishStatusSchema.or(z.literal('').transform(() => null));

const formRowSchema = z.object({
    bestLap: lapTimeTextSchema,
    entryId: z.string(),
    finishPosition: z.union([z.number(), z.literal('').transform(() => null)]),
    finishStatus: finishStatusSchema,
    lapsCompleted: z.coerce.number(),
    qualiLaps: z.coerce.number(),
    raceBestLap: lapTimeTextSchema,
    raceTime: lapTimeTextSchema,
});

type Entry = z.infer<typeof entrySchema>;

type FormRow = {
    bestLap: string;
    entry: Entry;
    finishPosition: number | string;
    finishStatus: FinishStatus | null;
    lapsCompleted: number | string;
    qualiLaps: number | string;
    raceBestLap: string;
    raceTime: string;
};

type Result = z.infer<typeof resultSchema>;

type ResultsFormProps = {
    entries: Entry[];
    results: Result[];
    roundId: string;
    seasonId: string;
};

type RoundResultsProps = ResultsFormProps & {
    hasUpdatePermission: boolean;
};

export function RoundResults({
    entries,
    hasUpdatePermission,
    results,
    roundId,
    seasonId,
}: RoundResultsProps) {
    return (
        <Stack>
            <Title order={2}>Results</Title>
            {hasUpdatePermission && (
                <ResultsForm
                    entries={entries}
                    results={results}
                    roundId={roundId}
                    seasonId={seasonId}
                />
            )}
            {!hasUpdatePermission && <ResultsTable results={results} />}
        </Stack>
    );
}

function ResultsTable({ results }: { results: Result[] }) {
    if (results.length === 0) {
        return <Text>No results yet.</Text>;
    }

    return (
        <Table>
            <Table.Thead>
                <Table.Tr>
                    <Table.Th>Pos</Table.Th>
                    <Table.Th>Car</Table.Th>
                    <Table.Th>Driver</Table.Th>
                    <Table.Th>Laps</Table.Th>
                    <Table.Th>Race time</Table.Th>
                    <Table.Th>Best lap</Table.Th>
                    <Table.Th>Qualifying</Table.Th>
                    <Table.Th>Points</Table.Th>
                </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
                {results.map(result => (
                    <Table.Tr key={result.entryId}>
                        <Table.Td>
                            {result.finishPosition ?? STATUS_LABELS[result.finishStatus]}
                        </Table.Td>
                        <Table.Td>{result.carNumber}</Table.Td>
                        <Table.Td>{result.displayName}</Table.Td>
                        <Table.Td>{result.lapsCompleted}</Table.Td>
                        <Table.Td>{formatLapTime(result.raceTime)}</Table.Td>
                        <Table.Td>{formatLapTime(result.raceBestLap)}</Table.Td>
                        <Table.Td>{formatLapTime(result.bestLap)}</Table.Td>
                        <Table.Td>{result.totalPoints}</Table.Td>
                    </Table.Tr>
                ))}
            </Table.Tbody>
        </Table>
    );
}

function ResultsForm({ entries, results, roundId, seasonId }: ResultsFormProps) {
    const queryClient = useQueryClient();

    const [rows, setRows] = useState(() => buildRows(entries, results));
    const [isConfirmingClear, setIsConfirmingClear] = useState(false);

    const save = useMutation({
        mutationFn: async (input: ResultInput) =>
            api.put(`rounds/${roundId}/results`, { json: input }).json(resultListSchema),
        onSuccess: async saved => {
            queryClient.setQueryData(resultListQuery(roundId).queryKey, saved);

            return queryClient.invalidateQueries({ queryKey: seasonQuery(seasonId).queryKey });
        },
    });

    const clear = useMutation({
        mutationFn: async () => api.delete(`rounds/${roundId}/results`),
        onSuccess: async () => {
            queryClient.setQueryData(resultListQuery(roundId).queryKey, { results: [] });
            setRows(buildRows(entries, []));
            setIsConfirmingClear(false);

            return queryClient.invalidateQueries({ queryKey: seasonQuery(seasonId).queryKey });
        },
    });

    const errorBody = errorBodySchema.safeParse(
        save.error instanceof HTTPError ? save.error.data : null,
    );
    const isConflict = save.error instanceof HTTPError && save.error.response.status === 409;
    const issueMessage = errorBody.data?.issues.map(issue => issue.message).join(' ');
    const saveErrorMessage = isConflict ? CONFLICT_MESSAGE : issueMessage || SAVE_FAILED_MESSAGE;

    const hasResults = results.length > 0;

    const updateRow = (entryId: string, changes: Partial<FormRow>) => {
        setRows(current =>
            current.map(row => {
                if (row.entry.id !== entryId) {
                    return row;
                }

                return { ...row, ...changes };
            }),
        );
    };

    const submit = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();

        const enteredRows = rows
            .filter(row => row.finishStatus !== null)
            .map(row => ({
                bestLap: row.bestLap,
                entryId: row.entry.id,
                finishPosition: row.finishStatus === 'classified' ? row.finishPosition : '',
                finishStatus: row.finishStatus,
                lapsCompleted: row.lapsCompleted,
                qualiLaps: row.qualiLaps,
                raceBestLap: row.raceBestLap,
                raceTime: row.raceTime,
            }));

        const parsed = z.array(formRowSchema).safeParse(enteredRows);

        if (!parsed.success) {
            return;
        }

        save.mutate({ results: parsed.data, source: 'manual' });
    };

    return (
        <form onSubmit={submit}>
            <Stack align="flex-start">
                <Table>
                    <Table.Thead>
                        <Table.Tr>
                            <Table.Th>Car</Table.Th>
                            <Table.Th>Driver</Table.Th>
                            <Table.Th>Status</Table.Th>
                            <Table.Th>Pos</Table.Th>
                            <Table.Th>Laps</Table.Th>
                            <Table.Th>Race time</Table.Th>
                            <Table.Th>Best lap</Table.Th>
                            <Table.Th>Qualifying</Table.Th>
                            <Table.Th>Qualifying laps</Table.Th>
                            <Table.Th>Points</Table.Th>
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {rows.map(row => {
                            const car = `car ${row.entry.carNumber}`;
                            const saved = results.find(result => result.entryId === row.entry.id);

                            return (
                                <Table.Tr key={row.entry.id}>
                                    <Table.Td>{row.entry.carNumber}</Table.Td>
                                    <Table.Td>{row.entry.driver.displayName}</Table.Td>
                                    <Table.Td>
                                        <NativeSelect
                                            aria-label={`Status, ${car}`}
                                            data={STATUS_OPTIONS}
                                            onChange={event =>
                                                updateRow(row.entry.id, {
                                                    finishStatus: statusOptionSchema.parse(
                                                        event.currentTarget.value,
                                                    ),
                                                })
                                            }
                                            value={row.finishStatus ?? ''}
                                        />
                                    </Table.Td>
                                    <Table.Td>
                                        {row.finishStatus === 'classified' && (
                                            <NumberInput
                                                allowDecimal={false}
                                                aria-label={`Position, ${car}`}
                                                min={1}
                                                onChange={value =>
                                                    updateRow(row.entry.id, {
                                                        finishPosition: value,
                                                    })
                                                }
                                                value={row.finishPosition}
                                                w={70}
                                            />
                                        )}
                                    </Table.Td>
                                    <Table.Td>
                                        <NumberInput
                                            allowDecimal={false}
                                            aria-label={`Laps, ${car}`}
                                            min={0}
                                            onChange={value =>
                                                updateRow(row.entry.id, { lapsCompleted: value })
                                            }
                                            value={row.lapsCompleted}
                                            w={70}
                                        />
                                    </Table.Td>
                                    <Table.Td>
                                        <LapTimeInput
                                            label={`Race time, ${car}`}
                                            onChange={raceTime =>
                                                updateRow(row.entry.id, { raceTime })
                                            }
                                            value={row.raceTime}
                                        />
                                    </Table.Td>
                                    <Table.Td>
                                        <LapTimeInput
                                            label={`Best lap, ${car}`}
                                            onChange={raceBestLap =>
                                                updateRow(row.entry.id, { raceBestLap })
                                            }
                                            value={row.raceBestLap}
                                        />
                                    </Table.Td>
                                    <Table.Td>
                                        <LapTimeInput
                                            label={`Qualifying lap, ${car}`}
                                            onChange={bestLap =>
                                                updateRow(row.entry.id, { bestLap })
                                            }
                                            value={row.bestLap}
                                        />
                                    </Table.Td>
                                    <Table.Td>
                                        <NumberInput
                                            allowDecimal={false}
                                            aria-label={`Qualifying laps, ${car}`}
                                            min={0}
                                            onChange={value =>
                                                updateRow(row.entry.id, { qualiLaps: value })
                                            }
                                            value={row.qualiLaps}
                                            w={70}
                                        />
                                    </Table.Td>
                                    <Table.Td>{saved?.totalPoints}</Table.Td>
                                </Table.Tr>
                            );
                        })}
                    </Table.Tbody>
                </Table>
                <Group>
                    <Button loading={save.isPending} type="submit">
                        Save results
                    </Button>
                    {hasResults && !isConfirmingClear && (
                        <Button
                            color="red"
                            onClick={() => setIsConfirmingClear(true)}
                            variant="outline"
                        >
                            Clear results
                        </Button>
                    )}
                </Group>
                {isConfirmingClear && (
                    <>
                        <Text>{CLEAR_QUESTION}</Text>
                        <Group>
                            <Button
                                color="red"
                                loading={clear.isPending}
                                onClick={() => clear.mutate()}
                            >
                                Clear
                            </Button>
                            <Button onClick={() => setIsConfirmingClear(false)} variant="default">
                                Cancel
                            </Button>
                        </Group>
                    </>
                )}
                {save.error && (
                    <Alert color="red" role="alert">
                        {saveErrorMessage}
                    </Alert>
                )}
                {clear.error && (
                    <Alert color="red" role="alert">
                        {CLEAR_FAILED_MESSAGE}
                    </Alert>
                )}
            </Stack>
        </form>
    );
}

type LapTimeInputProps = {
    label: string;
    onChange: (value: string) => void;
    value: string;
};

function LapTimeInput({ label, onChange, value }: LapTimeInputProps) {
    const parsed = lapTimeTextSchema.safeParse(value);

    return (
        <TextInput
            aria-label={label}
            error={parsed.error?.issues[0]?.message}
            onChange={event => onChange(event.currentTarget.value)}
            placeholder="m:ss.SSS"
            value={value}
            w={110}
        />
    );
}

function buildRows(entries: Entry[], results: Result[]): FormRow[] {
    return entries
        .filter(
            entry =>
                entry.status === 'confirmed' || results.some(result => result.entryId === entry.id),
        )
        .toSorted((first, second) => first.carNumber - second.carNumber)
        .map(entry => {
            const result = results.find(saved => saved.entryId === entry.id);

            return {
                bestLap: formatLapTime(result?.bestLap),
                entry,
                finishPosition: result?.finishPosition ?? '',
                finishStatus: result?.finishStatus ?? null,
                lapsCompleted: result?.lapsCompleted ?? 0,
                qualiLaps: result?.qualiLaps ?? 0,
                raceBestLap: formatLapTime(result?.raceBestLap),
                raceTime: formatLapTime(result?.raceTime),
            };
        });
}
