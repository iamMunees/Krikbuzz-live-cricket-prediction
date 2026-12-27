import { z } from 'zod';

export const adminSimulateSchema = z.preprocess(
  (value) => (value === undefined ? {} : value),
  z.object({
    matchId: z.string().trim().min(1).optional(),
    action: z.enum(['step', 'pause', 'resume', 'reset']).default('step'),
    outcome: z
      .union([
        z.literal(0),
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(6),
        z.literal('W'),
      ])
      .optional(),
    maxOvers: z.coerce.number().int().min(1).max(50).optional(),
  }),
);

export const ingestBallSchema = z.object({
  matchId: z.string().trim().min(1).default('demo'),
  sourceEventId: z.string().trim().min(1).max(128),
  sourceTimestamp: z.string().trim().min(1),
  runsOffBat: z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(6),
  ]),
  extraType: z.enum(['NONE', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE']).default('NONE'),
  extras: z.coerce.number().int().min(0).max(20).optional(),
  wicket: z.boolean().default(false),
  dismissalType: z
    .enum(['BOWLED', 'CAUGHT', 'LBW', 'RUN_OUT', 'STUMPED', 'HIT_WICKET', 'OTHER'])
    .optional(),
  outBatter: z.enum(['STRIKER', 'NON_STRIKER']).optional(),
  batsmanName: z.string().trim().min(1).max(80).optional(),
  bowlerName: z.string().trim().min(1).max(80).optional(),
});
