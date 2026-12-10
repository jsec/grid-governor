import type { Platform } from '@grid-governor/core/schemas';

export const PLATFORM_LABELS = {
    acc: 'ACC',
    iracing: 'iRacing',
    lmu: 'LMU',
} satisfies Record<Platform, string>;

export const SIM_ID_HINTS = {
    acc: 'SteamID64, without the S',
    iracing: 'iRacing customer ID',
    lmu: 'SteamID64',
} satisfies Record<Platform, string>;
