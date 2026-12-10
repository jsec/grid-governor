import { Alert, Button, Container, PasswordInput, Stack, TextInput, Title } from '@mantine/core';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useActionState } from 'react';
import { z } from 'zod';

import { authClient } from '../auth-client';

const credentialsSchema = z.object({
    email: z.string(),
    password: z.string(),
});

export function safeReturnTo(value: string): string {
    const url = URL.parse(value, location.origin);

    if (!url || url.origin !== location.origin) {
        return '/';
    }

    return `${url.pathname}${url.search}${url.hash}`;
}

export const Route = createFileRoute('/sign-in')({
    component: SignInRoute,
    validateSearch: z.object({
        returnTo: z.string().catch('/').transform(safeReturnTo),
    }),
});

function SignInRoute() {
    const { returnTo } = Route.useSearch();
    const navigate = useNavigate();

    const [error, submit, isPending] = useActionState(async (_: string, form: FormData) => {
        try {
            const credentials = credentialsSchema.parse(Object.fromEntries(form));
            const signIn = await authClient.signIn.email(credentials);

            if (signIn.error) {
                return signIn.error.message ?? 'Unable to sign in.';
            }

            await navigate({ to: returnTo });

            return '';
        } catch {
            return 'Unable to sign in.';
        }
    }, '');

    return (
        <Container py="xl" size="xs">
            <form action={submit}>
                <Stack>
                    <Title order={1}>Sign in</Title>
                    <TextInput
                        autoComplete="email"
                        label="Email"
                        name="email"
                        required
                        type="email"
                    />
                    <PasswordInput
                        autoComplete="current-password"
                        label="Password"
                        name="password"
                        required
                    />
                    {error && (
                        <Alert color="red" role="alert">
                            {error}
                        </Alert>
                    )}
                    <Button loading={isPending} type="submit">
                        Sign in
                    </Button>
                </Stack>
            </form>
        </Container>
    );
}
