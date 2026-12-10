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

export function errorMessage(
    error: Error | null,
    fallback: string,
    statusMessages: Partial<Record<number, string>> = {},
) {
    const status = error instanceof HTTPError ? error.response.status : 0;

    return statusMessages[status] ?? readErrorBody(error)?.error ?? fallback;
}
