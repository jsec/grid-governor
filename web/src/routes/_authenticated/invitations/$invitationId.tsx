import { Alert, Button, Container, Stack, Text, Title } from '@mantine/core';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, useLocation } from '@tanstack/react-router';

import { authClient } from '../../../auth-client';
import { AnchorLink } from '../../../components/anchor-link';
import { Pending } from '../../../lib/route-error';

export const Route = createFileRoute('/_authenticated/invitations/$invitationId')({
    component: InvitationRoute,
    remountDeps: ({ params }) => params,
});

function InvitationRoute() {
    const { invitationId } = Route.useParams();
    const { user } = Route.useRouteContext();
    const returnTo = useLocation({ select: location => location.href });
    const invitationQuery = useQuery({
        queryFn: async () => authClient.organization.getInvitation({ query: { id: invitationId } }),
        queryKey: ['invitation', user.id, invitationId],
        retry: false,
    });
    const acceptance = useMutation({
        mutationFn: async () => {
            const accepted = await authClient.organization.acceptInvitation({ invitationId });

            if (accepted.error) {
                throw new Error(accepted.error.message ?? 'Unable to accept invitation.');
            }

            return accepted.data;
        },
    });

    if (invitationQuery.isPending) {
        return <Pending />;
    }

    const invitation = invitationQuery.data?.data;
    const loadError = invitationQuery.data?.error ?? invitationQuery.error;

    if (!invitation) {
        return (
            <Container py="xl">
                <Stack align="flex-start">
                    <Title order={1}>Invitation unavailable</Title>
                    <Alert color="red" role="alert">
                        {loadError?.message ?? 'Invitation not found.'}
                    </Alert>
                    {invitationQuery.data?.error?.status === 403 && (
                        <AnchorLink search={{ returnTo }} to="/sign-in">
                            Sign in with a different account
                        </AnchorLink>
                    )}
                </Stack>
            </Container>
        );
    }

    return (
        <Container py="xl">
            <Stack align="flex-start">
                <Title order={1}>Organization invitation</Title>
                <Text>{`You have been invited to ${invitation.organizationName}.`}</Text>
                {acceptance.error && (
                    <Alert color="red" role="alert">
                        {acceptance.error.message}
                    </Alert>
                )}
                {acceptance.isSuccess && <Text>Invitation accepted.</Text>}
                {!acceptance.isSuccess && (
                    <Button loading={acceptance.isPending} onClick={() => acceptance.mutate()}>
                        Accept invitation
                    </Button>
                )}
            </Stack>
        </Container>
    );
}
