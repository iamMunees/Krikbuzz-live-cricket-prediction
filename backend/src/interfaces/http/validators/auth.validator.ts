import { z } from 'zod';

export const signupSchema = z.object({
  name: z
    .string({ message: 'Name is required' })
    .trim()
    .min(1, 'Name is required')
    .max(100, 'Name must be at most 100 characters'),
  email: z
    .string({ message: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('Invalid email format'),
  password: z
    .string({ message: 'Password is required' })
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number')
    .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character'),
});

export const loginSchema = z.object({
  email: z.string({ message: 'Email is required' }).trim().min(1, 'Email is required'),
  password: z.string({ message: 'Password is required' }).min(1, 'Password is required'),
});

export const refreshSchema = z.preprocess(
  (value) => (value === undefined ? {} : value),
  z.object({
    refreshToken: z.string().trim().min(1, 'Refresh token cannot be empty').optional(),
  }),
);
