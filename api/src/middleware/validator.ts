import type { ZodType } from 'zod';

import { errorBodySchema } from '@grid-governor/core/schemas';
import { validator } from 'hono/validator';

type ValidationTarget = 'form' | 'json' | 'query';

const validate =
    (target: ValidationTarget) =>
    <Schema extends ZodType>(schema: Schema) =>
        validator(target, (value, ctx) => {
            const parsed = schema.safeParse(value);

            if (!parsed.success) {
                const errorBody = errorBodySchema.parse({
                    error: 'Invalid request',
                    issues: parsed.error.issues,
                });

                return ctx.json(errorBody, 400);
            }

            return parsed.data;
        });

export const validateBody = validate('json');
export const validateQuery = validate('query');
export const validateForm = validate('form');
