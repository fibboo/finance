import { z } from 'zod';

import { categoryPurposeValues } from '@/lib/api-schema';

export const NAME_MAX_LENGTH = 32;

export const entityCreationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Enter a name.')
    .max(NAME_MAX_LENGTH)
    .refine((name) => !name.includes('\u0000')),
  classification_id: z.union([z.literal(''), z.uuid()]),
  category_purpose: z.enum(categoryPurposeValues),
});

export type EntityCreationInput = z.input<typeof entityCreationSchema>;
export type EntityCreation = z.output<typeof entityCreationSchema>;
