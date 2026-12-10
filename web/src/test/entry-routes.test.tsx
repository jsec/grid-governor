import type { driverSchema } from '@grid-governor/core/schemas';
import type { z } from 'zod';

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import {
    entryFixture,
    leagueFixture,
    mockEntries,
    mockLeagueRoles,
    mockRounds,
    mockSession,
    mockStandings,
    seasonFixture,
    server,
} from './msw';
import { renderRoute } from './render-route';

const seasonPath = '/seasons/7';

const withdrawnEntry = entryFixture({
    carNumber: 3,
    driver: {
        displayName: 'Max Driver',
        id: '6',
        platform: 'iracing',
        simId: 'sim-2',
    },
    id: '12',
    status: 'withdrawn',
});

async function findEntryRow(driverName: string) {
    const cell = await screen.findByRole('cell', { name: driverName });
    const row = cell.closest('tr');

    if (!row) {
        throw new Error('The driver cell is not in a table row');
    }

    return within(row);
}

function mockDriverLookup(driver: null | z.infer<typeof driverSchema>) {
    const searches: URLSearchParams[] = [];

    server.use(
        http.get('*/api/drivers', ({ request }) => {
            searches.push(new URL(request.url).searchParams);

            if (!driver) {
                return HttpResponse.json({ error: 'Not Found' }, { status: 404 });
            }

            return HttpResponse.json(driver);
        }),
    );

    return searches;
}

describe('season route entries', () => {
    beforeEach(() => {
        server.use(
            http.get('*/api/leagues/1', () => HttpResponse.json(leagueFixture())),
            http.get('*/api/seasons/7', () => HttpResponse.json(seasonFixture())),
        );
        mockSession('member@example.com');
        mockStandings([]);
        mockRounds([]);
        mockEntries([]);
        mockLeagueRoles({ leagueRoles: [], organizationRole: 'owner' });
    });

    describe('entry list', () => {
        it('should show each entry with its car, driver, sim ID and status', async () => {
            mockEntries([entryFixture(), withdrawnEntry]);
            renderRoute(seasonPath);

            const deeRow = await findEntryRow('Dee Driver');
            const maxRow = await findEntryRow('Max Driver');

            expect(deeRow.getByRole('cell', { name: '7' })).toBeInTheDocument();
            expect(deeRow.getByRole('cell', { name: 'sim-1' })).toBeInTheDocument();
            expect(deeRow.getByRole('cell', { name: 'Confirmed' })).toBeInTheDocument();
            expect(maxRow.getByRole('cell', { name: 'Withdrawn' })).toBeInTheDocument();
            expect(maxRow.getByRole('button', { name: 'Reinstate' })).toBeInTheDocument();
        });

        it('should say so when the season has no entries', async () => {
            renderRoute(seasonPath);

            const emptyMessage = await screen.findByText('No entries yet.');

            expect(emptyMessage).toBeInTheDocument();
        });

        it('should hide the add form and the actions from a steward', async () => {
            mockLeagueRoles({ leagueRoles: ['steward'], organizationRole: 'member' });
            mockEntries([entryFixture()]);
            renderRoute(seasonPath);

            const row = await findEntryRow('Dee Driver');

            expect(row.queryByRole('button')).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: 'Find driver' })).not.toBeInTheDocument();
        });
    });

    describe('add form', () => {
        it('should explain the sim ID on an ACC season', async () => {
            server.use(
                http.get('*/api/seasons/7', () =>
                    HttpResponse.json(seasonFixture({ platform: 'acc' })),
                ),
            );
            renderRoute(seasonPath);

            const hint = await screen.findByText('SteamID64, without the S');

            expect(hint).toBeInTheDocument();
        });

        it('should explain the sim ID on an LMU season', async () => {
            server.use(
                http.get('*/api/seasons/7', () =>
                    HttpResponse.json(seasonFixture({ platform: 'lmu' })),
                ),
            );
            renderRoute(seasonPath);

            const hint = await screen.findByText('SteamID64');

            expect(hint).toBeInTheDocument();
        });

        it('should explain the sim ID on an iRacing season', async () => {
            renderRoute(seasonPath);

            const hint = await screen.findByText('iRacing customer ID');

            expect(hint).toBeInTheDocument();
        });

        it('should look up the sim ID on the season platform and add the driver', async () => {
            const searches = mockDriverLookup(entryFixture().driver);
            let created: unknown;
            server.use(
                http.post('*/api/seasons/7/entries', async ({ request }) => {
                    created = await request.json();
                    mockEntries([entryFixture()]);

                    return HttpResponse.json(entryFixture(), { status: 201 });
                }),
            );
            renderRoute(seasonPath);

            const simId = await screen.findByLabelText(/^Sim ID/);
            fireEvent.change(simId, { target: { value: ' sim-1 ' } });
            fireEvent.click(screen.getByRole('button', { name: 'Find driver' }));

            const submitButton = await screen.findByRole('button', { name: 'Add Dee Driver' });
            fireEvent.change(screen.getByLabelText(/^Car number/), { target: { value: '7' } });
            fireEvent.click(submitButton);

            const row = await findEntryRow('Dee Driver');

            expect(row.getByRole('cell', { name: 'Confirmed' })).toBeInTheDocument();
            expect(searches.map(search => Object.fromEntries(search))).toStrictEqual([
                {
                    platform: 'iracing',
                    simId: 'sim-1',
                },
            ]);
            expect(created).toStrictEqual({ carNumber: 7, driverId: '5' });
        });

        it('should ask for a name when no driver has the sim ID and create one', async () => {
            mockDriverLookup(null);
            let created: unknown;
            server.use(
                http.post('*/api/seasons/7/entries', async ({ request }) => {
                    created = await request.json();

                    return HttpResponse.json(entryFixture(), { status: 201 });
                }),
            );
            renderRoute(seasonPath);

            const simId = await screen.findByLabelText(/^Sim ID/);
            fireEvent.change(simId, { target: { value: 'sim-9' } });
            fireEvent.click(screen.getByRole('button', { name: 'Find driver' }));

            const message = await screen.findByText(/No driver has sim ID sim-9 on iRacing/);
            fireEvent.change(screen.getByLabelText(/^Driver name/), {
                target: { value: 'New Driver' },
            });
            fireEvent.change(screen.getByLabelText(/^Car number/), { target: { value: '0' } });
            fireEvent.click(screen.getByRole('button', { name: 'Add new driver' }));

            await waitFor(() => expect(created).toBeDefined());

            expect(message).toBeInTheDocument();
            expect(created).toStrictEqual({
                carNumber: 0,
                driver: { displayName: 'New Driver', simId: 'sim-9' },
            });
        });

        it('should show the message for a car number taken in the season', async () => {
            mockDriverLookup(entryFixture().driver);
            server.use(
                http.post('*/api/seasons/7/entries', () =>
                    HttpResponse.json(
                        { error: 'That car number is taken in this season' },
                        { status: 409 },
                    ),
                ),
            );
            renderRoute(seasonPath);

            const simId = await screen.findByLabelText(/^Sim ID/);
            fireEvent.change(simId, { target: { value: 'sim-1' } });
            fireEvent.click(screen.getByRole('button', { name: 'Find driver' }));

            const submitButton = await screen.findByRole('button', { name: 'Add Dee Driver' });
            fireEvent.change(screen.getByLabelText(/^Car number/), { target: { value: '7' } });
            fireEvent.click(submitButton);

            const alert = await screen.findByRole('alert');

            expect(alert).toHaveTextContent('That car number is taken in this season');
        });
    });

    describe('row actions', () => {
        it('should change the car number', async () => {
            mockEntries([entryFixture()]);
            let saved: unknown;
            server.use(
                http.put('*/api/entries/11', async ({ request }) => {
                    saved = await request.json();
                    mockEntries([entryFixture({ carNumber: 8 })]);

                    return HttpResponse.json(entryFixture({ carNumber: 8 }));
                }),
            );
            renderRoute(seasonPath);

            const row = await findEntryRow('Dee Driver');
            fireEvent.click(row.getByRole('button', { name: 'Change number' }));
            fireEvent.change(row.getByLabelText(/^Car number/), { target: { value: '8' } });
            fireEvent.click(row.getByRole('button', { name: 'Save' }));

            const carCell = await row.findByRole('cell', { name: '8' });

            expect(carCell).toBeInTheDocument();
            expect(saved).toStrictEqual({ carNumber: 8 });
        });

        it('should show the message when the number is taken', async () => {
            mockEntries([entryFixture()]);
            server.use(
                http.put('*/api/entries/11', () =>
                    HttpResponse.json(
                        { error: 'That car number is taken in this season' },
                        { status: 409 },
                    ),
                ),
            );
            renderRoute(seasonPath);

            const row = await findEntryRow('Dee Driver');
            fireEvent.click(row.getByRole('button', { name: 'Change number' }));
            fireEvent.change(row.getByLabelText(/^Car number/), { target: { value: '3' } });
            fireEvent.click(row.getByRole('button', { name: 'Save' }));

            const alert = await row.findByRole('alert');

            expect(alert).toHaveTextContent('That car number is taken in this season');
        });

        it('should withdraw an entry', async () => {
            mockEntries([entryFixture()]);
            server.use(
                http.post('*/api/entries/11/withdraw', () => {
                    mockEntries([entryFixture({ status: 'withdrawn' })]);

                    return HttpResponse.json(entryFixture({ status: 'withdrawn' }));
                }),
            );
            renderRoute(seasonPath);

            const row = await findEntryRow('Dee Driver');
            fireEvent.click(row.getByRole('button', { name: 'Withdraw' }));

            const reinstate = await row.findByRole('button', { name: 'Reinstate' });

            expect(reinstate).toBeInTheDocument();
            expect(row.getByRole('cell', { name: 'Withdrawn' })).toBeInTheDocument();
        });

        it('should rename the driver', async () => {
            mockEntries([entryFixture()]);
            let saved: unknown;
            server.use(
                http.put('*/api/entries/11/driver', async ({ request }) => {
                    saved = await request.json();
                    const renamed = entryFixture({
                        driver: { ...entryFixture().driver, displayName: 'Dee Racer' },
                    });
                    mockEntries([renamed]);

                    return HttpResponse.json(renamed);
                }),
            );
            renderRoute(seasonPath);

            const row = await findEntryRow('Dee Driver');
            fireEvent.click(row.getByRole('button', { name: 'Rename driver' }));
            fireEvent.change(row.getByLabelText(/^Driver name/), {
                target: { value: 'Dee Racer' },
            });
            fireEvent.click(row.getByRole('button', { name: 'Save' }));

            const renamedRow = await findEntryRow('Dee Racer');

            expect(renamedRow.getByRole('cell', { name: '7' })).toBeInTheDocument();
            expect(saved).toStrictEqual({ displayName: 'Dee Racer' });
        });

        it('should delete an entry after confirmation', async () => {
            mockEntries([entryFixture(), withdrawnEntry]);
            server.use(
                http.delete('*/api/entries/11', () => {
                    mockEntries([withdrawnEntry]);

                    return new HttpResponse(null, { status: 204 });
                }),
            );
            renderRoute(seasonPath);

            const row = await findEntryRow('Dee Driver');
            fireEvent.click(row.getByRole('button', { name: 'Delete entry' }));

            const question = row.getByText(/Delete car 7, Dee Driver\?/);

            expect(question).toBeInTheDocument();

            fireEvent.click(row.getByRole('button', { name: 'Delete' }));

            await waitFor(() => expect(screen.queryByText('Dee Driver')).not.toBeInTheDocument());

            expect(screen.getByRole('cell', { name: 'Max Driver' })).toBeInTheDocument();
        });
    });

    describe('season form', () => {
        it('should lock the platform and still send it while the season has entries', async () => {
            mockEntries([entryFixture()]);
            let saved: unknown;
            server.use(
                http.put('*/api/seasons/7', async ({ request }) => {
                    saved = await request.json();

                    return HttpResponse.json(seasonFixture());
                }),
            );
            renderRoute(seasonPath);

            const platform = await screen.findByLabelText(/^Platform/);
            fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

            await waitFor(() => expect(saved).toBeDefined());

            expect(platform).toBeDisabled();
            expect(
                screen.getByText(/platform can't change because this season has entries/),
            ).toBeInTheDocument();
            expect(saved).toMatchObject({ platform: 'iracing' });
        });
    });
});
