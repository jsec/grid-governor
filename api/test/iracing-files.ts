type IracingResult = {
    bestLapTime?: number;
    carNumber: string;
    custId: number;
    finishPosition: number;
    laps: number;
    reasonOut?: string;
    teamId?: number;
};

export const iracingFile = (simsessionNumber: number, results: IracingResult[]) =>
    JSON.stringify({
        session_results: [
            {
                results: results.map(result => ({
                    best_lap_time: result.bestLapTime ?? -1,
                    cust_id: result.custId,
                    display_name: `Driver ${result.custId}`,
                    finish_position: result.finishPosition,
                    laps_complete: result.laps,
                    livery: { car_number: result.carNumber },
                    reason_out: result.reasonOut ?? 'Running',
                    team_id: result.teamId,
                })),
                simsession_number: simsessionNumber,
            },
        ],
    });
