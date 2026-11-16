import type { standingSchema } from '@grid-governor/core/schemas';
import type { z } from 'zod';

import { Stack, Table, Text, Title } from '@mantine/core';

type SeasonStandingsProps = {
    standings: z.infer<typeof standingSchema>[];
};

export function SeasonStandings({ standings }: SeasonStandingsProps) {
    return (
        <Stack>
            <Title order={2}>Standings</Title>
            {standings.length === 0 && <Text>No results yet.</Text>}
            {standings.length > 0 && (
                <Table aria-label="Standings">
                    <Table.Thead>
                        <Table.Tr>
                            <Table.Th>Place</Table.Th>
                            <Table.Th>Car</Table.Th>
                            <Table.Th>Driver</Table.Th>
                            <Table.Th>Points</Table.Th>
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {standings.map(standing => (
                            <Table.Tr key={standing.entryId}>
                                <Table.Td>{standing.place}</Table.Td>
                                <Table.Td>{standing.carNumber}</Table.Td>
                                <Table.Td>{standing.displayName}</Table.Td>
                                <Table.Td>{standing.points}</Table.Td>
                            </Table.Tr>
                        ))}
                    </Table.Tbody>
                </Table>
            )}
        </Stack>
    );
}
