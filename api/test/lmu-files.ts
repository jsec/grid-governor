type LmuDriver = {
    bestLap?: string;
    carNumber: string;
    finishStatus: string;
    finishTime?: string;
    laps: number;
    position: number;
    steamId?: string;
};

export const lmuFile = (sessionElement: string, drivers: LmuDriver[]) => {
    const driverElements = drivers.map(driver =>
        [
            '<Driver>',
            `<Name>Driver ${driver.position} &amp; Co</Name>`,
            `<CarNumber>${driver.carNumber}</CarNumber>`,
            `<Position>${driver.position}</Position>`,
            `<Laps>${driver.laps}</Laps>`,
            `<FinishStatus>${driver.finishStatus}</FinishStatus>`,
            driver.bestLap && `<BestLapTime>${driver.bestLap}</BestLapTime>`,
            driver.finishTime && `<FinishTime>${driver.finishTime}</FinishTime>`,
            driver.steamId && `<SteamID>${driver.steamId}</SteamID>`,
            '</Driver>',
        ]
            .filter(Boolean)
            .join(''),
    );

    return [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<!DOCTYPE rF [<!ENTITY rFEnt "rFactor Entity">]>',
        '<rFactorXML version="1.0">',
        '<RaceResults>',
        `<${sessionElement}>`,
        ...driverElements,
        `</${sessionElement}>`,
        '</RaceResults>',
        '</rFactorXML>',
    ].join('\n');
};
