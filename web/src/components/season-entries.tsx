import {
    type DriverRenameInput,
    type EntryInput,
    type EntryNumber,
    type entrySchema,
    type EntryStatus,
    errorBodySchema,
    type Platform,
} from '@grid-governor/core/schemas';
import {
    Alert,
    Button,
    Group,
    NumberInput,
    Stack,
    Table,
    Text,
    TextInput,
    Title,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HTTPError } from 'ky';
import { type SubmitEvent, useState } from 'react';
import { z } from 'zod';

import { api } from '../lib/api';
import { PLATFORM_LABELS } from '../lib/platforms';
import { driverLookupQuery } from '../queries/drivers';
import { entryListQuery } from '../queries/entries';

const ACC_SIM_ID_HINT = 'SteamID64, without the S';

const STATUS_LABELS = {
    confirmed: 'Confirmed',
    declined: 'Declined',
    pending: 'Pending',
    withdrawn: 'Withdrawn',
} satisfies Record<EntryStatus, string>;

const carNumberFormSchema = z.object({
    carNumber: z.coerce.number(),
});

const foundDriverFormSchema = z.object({
    carNumber: z.coerce.number(),
    driverId: z.string(),
});

const newDriverFormSchema = z.object({
    carNumber: z.coerce.number(),
    displayName: z.string(),
});

const renameFormSchema = z.object({
    displayName: z.string(),
});

const simIdFormSchema = z.object({
    simId: z.string().trim(),
});

type AddEntryProps = {
    platform: Platform;
    seasonId: string;
};

type Entry = z.infer<typeof entrySchema>;

type EntryAction = 'delete' | 'number' | 'rename';

type EntryRowProps = {
    entry: Entry;
    hasCreatePermission: boolean;
    hasDeletePermission: boolean;
    seasonId: string;
};

type SeasonEntriesProps = {
    entries: Entry[];
    hasCreatePermission: boolean;
    hasDeletePermission: boolean;
    platform: Platform;
    seasonId: string;
};

export function SeasonEntries({
    entries,
    hasCreatePermission,
    hasDeletePermission,
    platform,
    seasonId,
}: SeasonEntriesProps) {
    const hasActions = hasCreatePermission || hasDeletePermission;

    return (
        <Stack>
            <Title order={2}>Entries</Title>
            {entries.length === 0 && <Text>No entries yet.</Text>}
            {entries.length > 0 && (
                <Table>
                    <Table.Thead>
                        <Table.Tr>
                            <Table.Th>Car</Table.Th>
                            <Table.Th>Driver</Table.Th>
                            <Table.Th>Sim ID</Table.Th>
                            <Table.Th>Status</Table.Th>
                            {hasActions && <Table.Th>Actions</Table.Th>}
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {entries.map(entry => (
                            <EntryRow
                                entry={entry}
                                hasCreatePermission={hasCreatePermission}
                                hasDeletePermission={hasDeletePermission}
                                key={entry.id}
                                seasonId={seasonId}
                            />
                        ))}
                    </Table.Tbody>
                </Table>
            )}
            {hasCreatePermission && (
                <AddEntry key={entries.length} platform={platform} seasonId={seasonId} />
            )}
        </Stack>
    );
}

function AddEntry({ platform, seasonId }: AddEntryProps) {
    const queryClient = useQueryClient();
    const [simId, setSimId] = useState('');

    const lookup = useQuery({
        ...driverLookupQuery(platform, simId),
        enabled: simId !== '',
    });

    const creation = useMutation({
        mutationFn: async (input: EntryInput) =>
            api.post(`seasons/${seasonId}/entries`, { json: input }),
        onSuccess: async () =>
            queryClient.invalidateQueries({
                queryKey: entryListQuery(seasonId).queryKey,
            }),
    });

    const driver = lookup.data;
    const errorBody = errorBodySchema.safeParse(
        creation.error instanceof HTTPError ? creation.error.data : null,
    );
    const creationErrorMessage = errorBody.data?.error ?? creation.error?.message;
    const notFoundMessage =
        `No driver has sim ID ${simId} on ${PLATFORM_LABELS[platform]}. ` +
        'Name them to add a new driver.';

    const findDriver = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        const values = simIdFormSchema.parse({ simId: formData.get('simId') });

        creation.reset();
        setSimId(values.simId);
    };

    const addFoundDriver = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        const values = foundDriverFormSchema.parse({
            carNumber: formData.get('carNumber'),
            driverId: formData.get('driverId'),
        });

        creation.mutate(values);
    };

    const addNewDriver = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        const values = newDriverFormSchema.parse({
            carNumber: formData.get('carNumber'),
            displayName: formData.get('displayName'),
        });

        creation.mutate({
            carNumber: values.carNumber,
            driver: { displayName: values.displayName, simId },
        });
    };

    return (
        <Stack align="flex-start">
            <Title order={3}>Add an entry</Title>
            <form onSubmit={findDriver}>
                <Group align="flex-end">
                    <TextInput
                        description={platform === 'acc' ? ACC_SIM_ID_HINT : undefined}
                        label="Sim ID"
                        name="simId"
                        required
                    />
                    <Button loading={lookup.isFetching} type="submit" variant="default">
                        Find driver
                    </Button>
                </Group>
            </form>
            {lookup.isError && (
                <Alert color="red" role="alert">
                    The driver lookup failed.
                </Alert>
            )}
            {driver && (
                <form onSubmit={addFoundDriver}>
                    <input name="driverId" type="hidden" value={driver.id} />
                    <Group align="flex-end">
                        <CarNumberInput />
                        <Button loading={creation.isPending} type="submit">
                            {`Add ${driver.displayName}`}
                        </Button>
                    </Group>
                </form>
            )}
            {driver === null && (
                <form onSubmit={addNewDriver}>
                    <Stack align="flex-start">
                        <Text>{notFoundMessage}</Text>
                        <Group align="flex-end">
                            <TextInput label="Driver name" name="displayName" required />
                            <CarNumberInput />
                            <Button loading={creation.isPending} type="submit">
                                Add new driver
                            </Button>
                        </Group>
                    </Stack>
                </form>
            )}
            {creation.error && (
                <Alert color="red" role="alert">
                    {creationErrorMessage}
                </Alert>
            )}
        </Stack>
    );
}

function CarNumberInput({ defaultValue }: { defaultValue?: number }) {
    return (
        <NumberInput
            allowDecimal={false}
            defaultValue={defaultValue}
            label="Car number"
            max={999}
            min={0}
            name="carNumber"
            required
            w={120}
        />
    );
}

function EntryRow({ entry, hasCreatePermission, hasDeletePermission, seasonId }: EntryRowProps) {
    const queryClient = useQueryClient();
    const [action, setAction] = useState<EntryAction | null>(null);

    const onSuccess = async () => {
        setAction(null);

        return queryClient.invalidateQueries({ queryKey: entryListQuery(seasonId).queryKey });
    };

    const numberChange = useMutation({
        mutationFn: async (values: EntryNumber) => api.put(`entries/${entry.id}`, { json: values }),
        onSuccess,
    });

    const statusChange = useMutation({
        mutationFn: async (change: 'reinstate' | 'withdraw') =>
            api.post(`entries/${entry.id}/${change}`),
        onSuccess,
    });

    const rename = useMutation({
        mutationFn: async (values: DriverRenameInput) =>
            api.put(`entries/${entry.id}/driver`, { json: values }),
        onSuccess,
    });

    const deletion = useMutation({
        mutationFn: async () => api.delete(`entries/${entry.id}`),
        onSuccess,
    });

    const error = numberChange.error ?? statusChange.error ?? rename.error ?? deletion.error;
    const errorBody = errorBodySchema.safeParse(error instanceof HTTPError ? error.data : null);
    const errorMessage = errorBody.data?.error ?? error?.message;

    const hasActions = hasCreatePermission || hasDeletePermission;
    const isWithdrawn = entry.status === 'withdrawn';
    const statusChangeType = isWithdrawn ? 'reinstate' : 'withdraw';
    const statusChangeLabel = isWithdrawn ? 'Reinstate' : 'Withdraw';
    const deletionQuestion = `Delete car ${entry.carNumber}, ${entry.driver.displayName}? It can't be undone.`;

    const close = () => {
        setAction(null);
        numberChange.reset();
        statusChange.reset();
        rename.reset();
        deletion.reset();
    };

    const submitNumber = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        const values = carNumberFormSchema.parse({ carNumber: formData.get('carNumber') });

        numberChange.mutate(values);
    };

    const submitRename = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        const values = renameFormSchema.parse({ displayName: formData.get('displayName') });

        rename.mutate(values);
    };

    return (
        <Table.Tr>
            <Table.Td>{entry.carNumber}</Table.Td>
            <Table.Td>{entry.driver.displayName}</Table.Td>
            <Table.Td>{entry.driver.simId}</Table.Td>
            <Table.Td>{STATUS_LABELS[entry.status]}</Table.Td>
            {hasActions && (
                <Table.Td>
                    <Stack align="flex-start" gap="xs">
                        {action === null && (
                            <Group gap="xs">
                                {hasCreatePermission && (
                                    <>
                                        <Button
                                            onClick={() => setAction('number')}
                                            size="xs"
                                            variant="default"
                                        >
                                            Change number
                                        </Button>
                                        <Button
                                            loading={statusChange.isPending}
                                            onClick={() => statusChange.mutate(statusChangeType)}
                                            size="xs"
                                            variant="default"
                                        >
                                            {statusChangeLabel}
                                        </Button>
                                        <Button
                                            onClick={() => setAction('rename')}
                                            size="xs"
                                            variant="default"
                                        >
                                            Rename driver
                                        </Button>
                                    </>
                                )}
                                {hasDeletePermission && (
                                    <Button
                                        color="red"
                                        onClick={() => setAction('delete')}
                                        size="xs"
                                        variant="outline"
                                    >
                                        Delete entry
                                    </Button>
                                )}
                            </Group>
                        )}
                        {action === 'number' && (
                            <form onSubmit={submitNumber}>
                                <Group align="flex-end" gap="xs">
                                    <CarNumberInput defaultValue={entry.carNumber} />
                                    <Button loading={numberChange.isPending} type="submit">
                                        Save
                                    </Button>
                                    <Button onClick={close} variant="default">
                                        Cancel
                                    </Button>
                                </Group>
                            </form>
                        )}
                        {action === 'rename' && (
                            <form onSubmit={submitRename}>
                                <Group align="flex-end" gap="xs">
                                    <TextInput
                                        defaultValue={entry.driver.displayName}
                                        label="Driver name"
                                        name="displayName"
                                        required
                                    />
                                    <Button loading={rename.isPending} type="submit">
                                        Save
                                    </Button>
                                    <Button onClick={close} variant="default">
                                        Cancel
                                    </Button>
                                </Group>
                            </form>
                        )}
                        {action === 'delete' && (
                            <>
                                <Text>{deletionQuestion}</Text>
                                <Group gap="xs">
                                    <Button
                                        color="red"
                                        loading={deletion.isPending}
                                        onClick={() => deletion.mutate()}
                                    >
                                        Delete
                                    </Button>
                                    <Button onClick={close} variant="default">
                                        Cancel
                                    </Button>
                                </Group>
                            </>
                        )}
                        {error && (
                            <Alert color="red" role="alert">
                                {errorMessage}
                            </Alert>
                        )}
                    </Stack>
                </Table.Td>
            )}
        </Table.Tr>
    );
}
