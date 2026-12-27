import { z } from 'zod';

export const subscribePushSchema = z.object({
  matchId: z.string().trim().min(1).default('demo'),
  subscription: z.object({
    endpoint: z.string().trim().url('Valid push endpoint URL is required'),
    keys: z.object({
      p256dh: z.string().trim().min(1, 'p256dh key is required'),
      auth: z.string().trim().min(1, 'auth key is required'),
    }),
  }),
});

export const unsubscribePushSchema = z.object({
  endpoint: z.string().trim().url('Valid push endpoint URL is required'),
});
