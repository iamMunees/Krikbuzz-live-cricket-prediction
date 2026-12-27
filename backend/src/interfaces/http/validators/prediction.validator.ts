import { z } from 'zod';

export const createPredictionSchema = z.object({
  matchId: z.string().trim().min(1).default('demo'),
  overNumber: z.coerce
    .number({ message: 'overNumber must be an integer' })
    .int('overNumber must be an integer')
    .min(0, 'overNumber must be >= 0'),
  bucket: z.enum(['0-5', '6-10', '11+'], {
    message: 'bucket must be one of 0-5, 6-10, 11+',
  }),
});
