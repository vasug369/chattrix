import { z } from 'zod';

export const exportSchema = {
  query: z.object({ format: z.enum(['json']).default('json') }).strict(),
};
