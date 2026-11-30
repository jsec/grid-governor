import { errorBodySchema } from '@grid-governor/core/schemas';
import { HTTPError } from 'ky';
import { z } from 'zod';

export const optionalNumberSchema = z.string().transform(value => {
    if (value === '') {
        return null;
    }

    return Number(value);
});

export function readErrorBody(error: Error | null) {
    return errorBodySchema.safeParse(error instanceof HTTPError ? error.data : null).data;
}
