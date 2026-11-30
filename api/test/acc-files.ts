const ACC_NO_LAP = 2_147_483_647;

type AccCar = {
    bestLap?: number;
    carNumber: number;
    laps: number;
    steamIds: string[];
    totalTime?: number;
};

export const accFile = (sessionType: string, cars: AccCar[]) =>
    JSON.stringify({
        sessionResult: {
            leaderBoardLines: cars.map(car => {
                const drivers = car.steamIds.map(steamId => ({
                    firstName: 'Driver',
                    lastName: steamId,
                    playerId: `S${steamId}`,
                }));
                const [currentDriver] = drivers;

                return {
                    car: {
                        drivers,
                        raceNumber: car.carNumber,
                    },
                    currentDriver,
                    timing: {
                        bestLap: car.bestLap ?? ACC_NO_LAP,
                        lapCount: car.laps,
                        totalTime: car.totalTime ?? 0,
                    },
                };
            }),
        },
        sessionType,
    });
