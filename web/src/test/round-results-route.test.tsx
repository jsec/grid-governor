import { importResponseSchema } from '@grid-governor/core/schemas';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import {
    entryFixture,
    leagueFixture,
    mockEntries,
    mockLeagueRoles,
    mockResultImport,
    mockResults,
    mockRounds,
    mockSession,
    mockStandings,
    resultFixture,
    roundFixture,
    seasonFixture,
    server,
} from './msw';
import { renderRoute } from './render-route';

const roundPath = '/seasons/7/rounds/3';

const entries = [
    entryFixture(),
    entryFixture({
        carNumber: 2,
        driver: {
            displayName: 'Max Driver',
            id: '6',
            platform: 'iracing',
            simId: 'sim-2',
        },
        id: '12',
    }),
    entryFixture({
        carNumber: 9,
        driver: {
            displayName: 'Wes Withdrawn',
            id: '7',
            platform: 'iracing',
            simId: 'sim-3',
        },
        id: '13',
        status: 'withdrawn',
    }),
    entryFixture({
        carNumber: 5,
        driver: {
            displayName: 'Nia Nostart',
            id: '8',
            platform: 'iracing',
            simId: 'sim-4',
        },
        id: '14',
        status: 'withdrawn',
    }),
];

const savedResults = [
    resultFixture(),
    resultFixture({
        bestLap: null,
        carNumber: 9,
        displayName: 'Wes Withdrawn',
        entryId: '13',
        finishPosition: null,
        finishStatus: 'dnf',
        lapsCompleted: 12,
        positionPoints: 0,
        qualiLaps: 0,
        raceBestLap: null,
        raceTime: null,
        totalPoints: 0,
    }),
];

const draftRow = {
    bestLap: null,
    entryId: '12',
    finishPosition: null,
    finishStatus: 'dns',
    lapsCompleted: 0,
    qualiLaps: 0,
    raceBestLap: null,
    raceTime: null,
};

const raceImport = importResponseSchema.parse({
    draft: [
        {
            ...draftRow,
            finishPosition: 1,
            finishStatus: 'classified',
            lapsCompleted: 20,
            raceBestLap: 90_500,
            raceTime: 1_800_000,
        },
    ],
    unmatched: [
        {
            carNumber: 99,
            name: 'Una Known',
            simIds: ['76561190000000099'],
        },
    ],
});

const qualifyingImport = importResponseSchema.parse({
    draft: [{ ...draftRow, bestLap: 88_250, qualiLaps: 5 }],
    unmatched: [],
});

function chooseFile(inputName: string) {
    const input = document.querySelector(`input[name="${inputName}"]`);

    if (!input) {
        throw new Error(`No file input named ${inputName}`);
    }

    fireEvent.change(input, { target: { files: [new File(['{}'], 'results.json')] } });
}

describe('round results', () => {
    beforeEach(() => {
        server.use(
            http.get('*/api/leagues/1', () => HttpResponse.json(leagueFixture())),
            http.get('*/api/seasons/7', () => HttpResponse.json(seasonFixture())),
        );
        mockSession('member@example.com');
        mockRounds([roundFixture()]);
        mockEntries(entries);
        mockResults(savedResults);
        mockStandings([]);
    });

    describe('results form', () => {
        beforeEach(() => {
            mockLeagueRoles({ leagueRoles: ['manager'], organizationRole: 'member' });
        });

        it('should list confirmed entries and withdrawn entries with a result, by car number', async () => {
            renderRoute(roundPath);

            await screen.findByLabelText('Status, car 2');

            const statusLabels = screen
                .getAllByLabelText(/^Status, car/)
                .map(select => select.getAttribute('aria-label'));

            expect(statusLabels).toStrictEqual(['Status, car 2', 'Status, car 7', 'Status, car 9']);
        });

        it('should fill each row from the saved results', async () => {
            renderRoute(roundPath);

            const status = await screen.findByLabelText('Status, car 7');

            expect(status).toHaveValue('classified');
            expect(screen.getByLabelText('Position, car 7')).toHaveValue('1');
            expect(screen.getByLabelText('Race time, car 7')).toHaveValue('30:50.300');
            expect(screen.getByLabelText('Qualifying lap, car 7')).toHaveValue('1:29.456');
            expect(screen.getByLabelText('Status, car 2')).toHaveValue('');
        });

        it('should send only rows with a status, with times in milliseconds', async () => {
            let saved: unknown;
            server.use(
                http.put('*/api/rounds/3/results', async ({ request }) => {
                    saved = await request.json();

                    return HttpResponse.json({ results: savedResults });
                }),
            );
            renderRoute(roundPath);

            const status = await screen.findByLabelText('Status, car 2');
            fireEvent.change(status, { target: { value: 'dsq' } });
            fireEvent.change(screen.getByLabelText('Qualifying lap, car 2'), {
                target: { value: '1:29.001' },
            });
            fireEvent.click(screen.getByRole('button', { name: 'Save results' }));

            await waitFor(() => expect(saved).toBeDefined());

            expect(saved).toStrictEqual({
                results: [
                    {
                        bestLap: 89_001,
                        entryId: '12',
                        finishPosition: null,
                        finishStatus: 'dsq',
                        lapsCompleted: 0,
                        qualiLaps: 0,
                        raceBestLap: null,
                        raceTime: null,
                    },
                    {
                        bestLap: 89_456,
                        entryId: '11',
                        finishPosition: 1,
                        finishStatus: 'classified',
                        lapsCompleted: 20,
                        qualiLaps: 4,
                        raceBestLap: 91_002,
                        raceTime: 1_850_300,
                    },
                    {
                        bestLap: null,
                        entryId: '13',
                        finishPosition: null,
                        finishStatus: 'dnf',
                        lapsCompleted: 12,
                        qualiLaps: 0,
                        raceBestLap: null,
                        raceTime: null,
                    },
                ],
                source: 'manual',
            });
        });

        it('should show the saved points after saving', async () => {
            server.use(
                http.put('*/api/rounds/3/results', () =>
                    HttpResponse.json({
                        results: [
                            ...savedResults,
                            resultFixture({
                                carNumber: 2,
                                entryId: '12',
                                finishPosition: 2,
                                totalPoints: 18,
                            }),
                        ],
                    }),
                ),
            );
            renderRoute(roundPath);

            const status = await screen.findByLabelText('Status, car 2');
            fireEvent.change(status, { target: { value: 'classified' } });
            fireEvent.change(screen.getByLabelText('Position, car 2'), { target: { value: '2' } });
            fireEvent.click(screen.getByRole('button', { name: 'Save results' }));

            const points = await screen.findByText('18');

            expect(points).toBeInTheDocument();
        });

        it('should refresh the season standings after saving', async () => {
            const standing = {
                carNumber: 7,
                displayName: 'Dee Driver',
                entryId: '11',
                place: 1,
            };
            let points = 0;
            server.use(
                http.get('*/api/seasons/7/standings', () =>
                    HttpResponse.json({ standings: [{ ...standing, points }] }),
                ),
                http.put('*/api/rounds/3/results', () => {
                    points = 25;

                    return HttpResponse.json({ results: savedResults });
                }),
            );
            const router = renderRoute('/seasons/7');

            await screen.findByRole('table', { name: 'Standings' });
            await router.navigate({
                params: { roundId: '3', seasonId: '7' },
                to: '/seasons/$seasonId/rounds/$roundId',
            });

            const button = await screen.findByRole('button', { name: 'Save results' });
            fireEvent.click(button);

            await waitFor(() => expect(points).toBe(25));
            await router.navigate({ params: { seasonId: '7' }, to: '/seasons/$seasonId' });

            const table = await screen.findByRole('table', { name: 'Standings' });

            await waitFor(() => expect(within(table).getByText('25')).toBeInTheDocument());
        });

        it('should show an error for a badly typed time and send nothing', async () => {
            let isSaved = false;
            server.use(
                http.put('*/api/rounds/3/results', () => {
                    isSaved = true;

                    return HttpResponse.json({ results: savedResults });
                }),
            );
            renderRoute(roundPath);

            const raceTime = await screen.findByLabelText('Race time, car 7');
            fireEvent.change(raceTime, { target: { value: '83.456' } });
            fireEvent.click(screen.getByRole('button', { name: 'Save results' }));

            const error = await screen.findByText('Use m:ss.SSS');

            expect(error).toBeInTheDocument();
            expect(isSaved).toBe(false);
        });

        it('should show the position message from a 400', async () => {
            server.use(
                http.put('*/api/rounds/3/results', () =>
                    HttpResponse.json(
                        {
                            error: 'Invalid request',
                            issues: [
                                {
                                    message:
                                        'Classified positions must run 1, 2, 3… with no gaps or repeats',
                                    path: ['results'],
                                },
                            ],
                        },
                        { status: 400 },
                    ),
                ),
            );
            renderRoute(roundPath);

            const button = await screen.findByRole('button', { name: 'Save results' });
            fireEvent.click(button);

            const alert = await screen.findByRole('alert');

            expect(alert).toHaveTextContent(
                'Classified positions must run 1, 2, 3… with no gaps or repeats',
            );
        });

        it('should explain a 409', async () => {
            server.use(
                http.put('*/api/rounds/3/results', () =>
                    HttpResponse.json({ error: 'Conflict' }, { status: 409 }),
                ),
            );
            renderRoute(roundPath);

            const button = await screen.findByRole('button', { name: 'Save results' });
            fireEvent.click(button);

            const alert = await screen.findByRole('alert');

            expect(alert).toHaveTextContent('Only confirmed entries can have results.');
        });

        it('should clear the results after confirmation', async () => {
            let isCleared = false;
            server.use(
                http.delete('*/api/rounds/3/results', () => {
                    isCleared = true;

                    return new HttpResponse(null, { status: 204 });
                }),
            );
            renderRoute(roundPath);

            const button = await screen.findByRole('button', { name: 'Clear results' });
            fireEvent.click(button);

            const question = screen.getByText(/Clear every result in this round\?/);

            expect(question).toBeInTheDocument();

            fireEvent.click(screen.getByRole('button', { name: 'Clear' }));

            await waitFor(() => expect(isCleared).toBe(true));

            const status = await screen.findByLabelText('Status, car 7');

            await waitFor(() => expect(status).toHaveValue(''));

            expect(screen.queryByLabelText('Status, car 9')).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: 'Clear results' })).not.toBeInTheDocument();
        });

        it('should not offer to clear a round with no results', async () => {
            mockResults([]);
            renderRoute(roundPath);

            await screen.findByRole('button', { name: 'Save results' });

            expect(screen.queryByRole('button', { name: 'Clear results' })).not.toBeInTheDocument();
        });

        it('should say so when clearing fails', async () => {
            server.use(
                http.delete('*/api/rounds/3/results', () =>
                    HttpResponse.json({ error: 'Internal error' }, { status: 500 }),
                ),
            );
            renderRoute(roundPath);

            const button = await screen.findByRole('button', { name: 'Clear results' });
            fireEvent.click(button);
            fireEvent.click(screen.getByRole('button', { name: 'Clear' }));

            const alert = await screen.findByRole('alert');

            expect(alert).toHaveTextContent("The results couldn't be cleared.");
        });
    });

    describe('results import', () => {
        beforeEach(() => {
            mockLeagueRoles({ leagueRoles: ['manager'], organizationRole: 'member' });
            server.use(
                http.get('*/api/seasons/7', () =>
                    HttpResponse.json(seasonFixture({ platform: 'acc' })),
                ),
            );
        });

        it('should fill the race columns from a race file and list unmatched cars', async () => {
            mockResultImport(raceImport);
            renderRoute(roundPath);

            await screen.findByText('Race file');
            chooseFile('raceFile');

            const unmatchedTitle = await screen.findByText("1 row isn't in the entry list");

            expect(unmatchedTitle).toBeInTheDocument();
            expect(screen.getByText('Una Known, car 99, 76561190000000099')).toBeInTheDocument();
            expect(screen.getByLabelText('Status, car 2')).toHaveValue('classified');
            expect(screen.getByLabelText('Position, car 2')).toHaveValue('1');
            expect(screen.getByLabelText('Laps, car 2')).toHaveValue('20');
            expect(screen.getByLabelText('Race time, car 2')).toHaveValue('30:00.000');
            expect(screen.getByLabelText('Best lap, car 2')).toHaveValue('1:30.500');
        });

        it('should keep the qualifying times when the race file is imported second', async () => {
            mockResultImport(qualifyingImport);
            renderRoute(roundPath);

            await screen.findByText('Qualifying file');
            chooseFile('qualifyingFile');

            const qualifyingLap = screen.getByLabelText('Qualifying lap, car 2');

            await waitFor(() => expect(qualifyingLap).toHaveValue('1:28.250'));

            mockResultImport(raceImport);
            chooseFile('raceFile');

            const status = screen.getByLabelText('Status, car 2');

            await waitFor(() => expect(status).toHaveValue('classified'));

            expect(qualifyingLap).toHaveValue('1:28.250');
            expect(screen.getByLabelText('Qualifying laps, car 2')).toHaveValue('5');
        });

        it('should save an imported draft with source import', async () => {
            let saved: unknown;
            mockResults([]);
            mockResultImport(qualifyingImport);
            server.use(
                http.put('*/api/rounds/3/results', async ({ request }) => {
                    saved = await request.json();

                    return HttpResponse.json({ results: savedResults });
                }),
            );
            renderRoute(roundPath);

            await screen.findByText('Qualifying file');
            chooseFile('qualifyingFile');

            const status = screen.getByLabelText('Status, car 2');

            await waitFor(() => expect(status).toHaveValue('dns'));

            fireEvent.click(screen.getByRole('button', { name: 'Save results' }));

            await waitFor(() => expect(saved).toBeDefined());

            expect(saved).toMatchObject({
                results: [{ bestLap: 88_250, entryId: '12', finishStatus: 'dns', qualiLaps: 5 }],
                source: 'import',
            });
        });

        it("should show the server's reason for rejecting a file", async () => {
            server.use(
                http.post('*/api/rounds/3/results/import', () =>
                    HttpResponse.json({ error: "This isn't a race file" }, { status: 400 }),
                ),
            );
            renderRoute(roundPath);

            await screen.findByText('Race file');
            chooseFile('raceFile');

            const alert = await screen.findByRole('alert');

            expect(alert).toHaveTextContent("This isn't a race file");
        });

        it('should say so when the file is too large', async () => {
            server.use(
                http.post('*/api/rounds/3/results/import', () =>
                    HttpResponse.json({ error: 'Payload Too Large' }, { status: 413 }),
                ),
            );
            renderRoute(roundPath);

            await screen.findByText('Race file');
            chooseFile('raceFile');

            const alert = await screen.findByRole('alert');

            expect(alert).toHaveTextContent('The file is too large to import.');
        });

        it('should offer an import on an LMU season and list a driver with no SteamID by car', async () => {
            server.use(
                http.get('*/api/seasons/7', () =>
                    HttpResponse.json(seasonFixture({ platform: 'lmu' })),
                ),
            );
            mockResultImport({
                draft: [],
                unmatched: [{ carNumber: 4, name: 'Lou Mans', simIds: [] }],
            });
            renderRoute(roundPath);

            await screen.findByText('Race file');
            chooseFile('raceFile');

            const unmatchedDriver = await screen.findByText('Lou Mans, car 4');

            expect(unmatchedDriver).toBeInTheDocument();
        });

        it('should not offer an import on a platform without an importer', async () => {
            server.use(http.get('*/api/seasons/7', () => HttpResponse.json(seasonFixture())));
            renderRoute(roundPath);

            await screen.findByRole('button', { name: 'Save results' });

            expect(screen.queryByText('Race file')).not.toBeInTheDocument();
        });
    });

    describe('results table', () => {
        it('should show saved results without inputs to a steward', async () => {
            mockLeagueRoles({ leagueRoles: ['steward'], organizationRole: 'member' });
            renderRoute(roundPath);

            const driver = await screen.findByText('Dee Driver');

            expect(driver).toBeInTheDocument();
            expect(screen.getByText('30:50.300')).toBeInTheDocument();
            expect(screen.getByText('DNF')).toBeInTheDocument();
            expect(screen.queryByLabelText('Status, car 7')).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: 'Save results' })).not.toBeInTheDocument();
            expect(screen.queryByRole('button', { name: 'Clear results' })).not.toBeInTheDocument();
        });

        it('should say so when the round has no results', async () => {
            mockLeagueRoles({ leagueRoles: [], organizationRole: 'member' });
            mockResults([]);
            renderRoute(roundPath);

            const emptyMessage = await screen.findByText('No results yet.');

            expect(emptyMessage).toBeInTheDocument();
        });
    });
});
