import {
    errorBodySchema,
    platformSchema,
    type seasonInputSchema,
} from '@grid-governor/core/schemas';
import {
    Alert,
    Button,
    Group,
    Input,
    NativeSelect,
    NumberInput,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { HTTPError } from 'ky';
import { type SubmitEvent, useState } from 'react';
import { z } from 'zod';

import { PLATFORM_LABELS } from '../lib/platforms';

const optionalNumber = z.string().transform(value => {
    if (value === '') {
        return null;
    }

    return Number(value);
});

const PLATFORM_OPTIONS = Object.entries(PLATFORM_LABELS).map(([value, label]) => ({
    label,
    value,
}));

const seasonFormSchema = z.object({
    dropWorst: z.coerce.number(),
    expiryRounds: optionalNumber,
    fastestLapBonus: z.coerce.number(),
    name: z.string(),
    platform: platformSchema,
    pointsScheme: z.array(z.coerce.number()),
    poleBonus: z.coerce.number(),
});

export type SeasonFormValues = z.input<typeof seasonInputSchema>;

type SeasonFormProps = {
    conflictMessage: string;
    error: Error | null;
    hasEntries: boolean;
    isPending: boolean;
    isScoringLocked: boolean;
    onSubmit: (values: SeasonFormValues) => void;
    season: SeasonFormValues;
    submitLabel: string;
};

export function SeasonForm({
    conflictMessage,
    error,
    hasEntries,
    isPending,
    isScoringLocked,
    onSubmit,
    season,
    submitLabel,
}: SeasonFormProps) {
    const [positionCount, setPositionCount] = useState(season.pointsScheme.length);

    const errorBody = errorBodySchema.safeParse(error instanceof HTTPError ? error.data : null);
    const issues = errorBody.data?.issues ?? [];
    const fieldError = (field: keyof SeasonFormValues) =>
        issues.find(issue => issue.path[0] === field)?.message;

    const isConflict = error instanceof HTTPError && error.response.status === 409;
    const errorMessage = isConflict ? conflictMessage : (errorBody.data?.error ?? error?.message);

    const isPlatformLocked = isScoringLocked || hasEntries;
    const lockMessage = isScoringLocked
        ? "The scoring can't change because this season has results."
        : "The platform can't change because this season has entries.";

    const positions = Array.from({ length: positionCount }, (_, index) => index);

    const submit = (event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        const values = seasonFormSchema.parse({
            dropWorst: formData.get('dropWorst'),
            expiryRounds: formData.get('expiryRounds'),
            fastestLapBonus: formData.get('fastestLapBonus'),
            name: formData.get('name'),
            platform: formData.get('platform'),
            pointsScheme: formData.getAll('pointsScheme'),
            poleBonus: formData.get('poleBonus'),
        });

        onSubmit(values);
    };

    return (
        <form onSubmit={submit}>
            <Stack align="flex-start">
                <TextInput
                    defaultValue={season.name}
                    error={fieldError('name')}
                    label="Name"
                    name="name"
                    required
                />
                <NativeSelect
                    data={PLATFORM_OPTIONS}
                    defaultValue={season.platform}
                    disabled={isPlatformLocked}
                    error={fieldError('platform')}
                    label="Platform"
                    name="platform"
                />
                {isPlatformLocked && (
                    <>
                        <input name="platform" type="hidden" value={season.platform} />
                        <Text>{lockMessage}</Text>
                    </>
                )}
                <Input.Wrapper
                    error={fieldError('pointsScheme')}
                    label="Points by finishing position"
                >
                    <Group>
                        {positions.map(index => (
                            <NumberInput
                                allowDecimal={false}
                                defaultValue={season.pointsScheme[index] ?? 0}
                                key={index}
                                label={`Position ${index + 1}`}
                                min={0}
                                name="pointsScheme"
                                readOnly={isScoringLocked}
                                required
                                w={100}
                            />
                        ))}
                    </Group>
                </Input.Wrapper>
                <Group>
                    <Button
                        disabled={isScoringLocked}
                        onClick={() => setPositionCount(positionCount + 1)}
                        variant="default"
                    >
                        Add position
                    </Button>
                    <Button
                        disabled={isScoringLocked || positionCount === 1}
                        onClick={() => setPositionCount(positionCount - 1)}
                        variant="default"
                    >
                        Remove last position
                    </Button>
                </Group>
                <NumberInput
                    allowDecimal={false}
                    defaultValue={season.poleBonus}
                    error={fieldError('poleBonus')}
                    label="Pole bonus (points)"
                    min={0}
                    name="poleBonus"
                    readOnly={isScoringLocked}
                    required
                />
                <NumberInput
                    allowDecimal={false}
                    defaultValue={season.fastestLapBonus}
                    error={fieldError('fastestLapBonus')}
                    label="Fastest lap bonus (points)"
                    min={0}
                    name="fastestLapBonus"
                    readOnly={isScoringLocked}
                    required
                />
                <NumberInput
                    allowDecimal={false}
                    defaultValue={season.dropWorst}
                    error={fieldError('dropWorst')}
                    label="Dropped rounds"
                    min={0}
                    name="dropWorst"
                    readOnly={isScoringLocked}
                    required
                />
                <NumberInput
                    allowDecimal={false}
                    defaultValue={season.expiryRounds ?? ''}
                    description="Leave empty for penalty points to expire at the end of the season"
                    error={fieldError('expiryRounds')}
                    label="Penalty points expire after (rounds)"
                    min={1}
                    name="expiryRounds"
                    readOnly={isScoringLocked}
                />
                {error && issues.length === 0 && (
                    <Alert color="red" role="alert">
                        {errorMessage}
                    </Alert>
                )}
                <Button loading={isPending} type="submit">
                    {submitLabel}
                </Button>
            </Stack>
        </form>
    );
}
