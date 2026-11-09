import { driverSchema } from '@grid-governor/core/schemas';
import { createTestDatabase,type TestDatabase } from '@grid-governor/core/testing/database';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestApp, seedOrganization, signIn } from '../../test/helpers.ts';

describe('driver routes', () => {
    let fixture: TestDatabase;
    let driverId: string;
    let app: ReturnType<typeof createTestApp>['app'];
    let request: (path: string) => Promise<Response>;

    beforeEach(async () => {
        fixture = await createTestDatabase();
        await seedOrganization(fixture.db);

        const driver = await fixture.db.insertInto('driver')
            .values([
                {
                    displayName: 'Dee Driver',
                    platform: 'iracing',
                    simId: 'sim-1',
                },
                {
                    displayName: 'Ace Driver',
                    platform: 'acc',
                    simId: 'sim-2',
                },
            ])
            .returning('driverId')
            .executeTakeFirstOrThrow();

        driverId = driver.driverId;

        const testApp = createTestApp(fixture.db);
        app = testApp.app;

        request = async (path) => {
            const cookie = await signIn(testApp.auth, 'driver@example.test');

            return app.request(path, { headers: { cookie } });
        };
    });

    afterEach(async () => {
        await fixture.destroy();
    });

    describe('GET /api/drivers', () => {
        it('should return the driver with that platform and trimmed sim ID', async () => {
            const response = await request('/api/drivers?platform=iracing&simId=%20sim-1%20');
            const body = await response.json();

            expect(response.status).toBe(200);
            expect(driverSchema.parse(body)).toStrictEqual({
                displayName: 'Dee Driver',
                id: driverId,
                platform: 'iracing',
                simId: 'sim-1',
            });
        });

        it.each([
            '/api/drivers?platform=acc&simId=sim-1',
            '/api/drivers?platform=iracing&simId=sim-3',
        ])('should respond 404 to %s', async (path) => {
            const response = await request(path);

            expect(response.status).toBe(404);
        });

        it('should respond 400 to an unknown platform and a missing sim ID', async () => {
            const response = await request('/api/drivers?platform=rfactor');
            const body = await response.json();

            expect(response.status).toBe(400);
            expect(body).toMatchObject({
                error: 'Invalid request',
                issues: [
                    { path: ['platform'] },
                    { path: ['simId'] },
                ],
            });
        });

        it('should respond 401 when signed out', async () => {
            const response = await app.request('/api/drivers?platform=iracing&simId=sim-1');

            expect(response.status).toBe(401);
        });
    });
});
