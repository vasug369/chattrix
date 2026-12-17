import { z } from 'zod';
import { objectId, paginationQuery } from './common.js';

const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{1,60}$/, 'Not a valid community link');
const name = z.string().trim().min(3, 'Name must be at least 3 characters').max(50, 'Name must be at most 50 characters');
const description = z.string().trim().max(300, 'Description must be at most 300 characters');
const visibility = z.enum(['public', 'private']);
const joinPolicy = z.enum(['open', 'approval']);

export const createCommunitySchema = {
  body: z.object({ name, description: description.optional(), visibility: visibility.optional(), joinPolicy: joinPolicy.optional() }).strict(),
};

export const updateCommunitySchema = {
  params: z.object({ slug }),
  body: z
    .object({ name: name.optional(), description: description.optional(), visibility: visibility.optional(), joinPolicy: joinPolicy.optional() })
    .strict()
    .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' }),
};

export const slugParamSchema = { params: z.object({ slug }) };

export const discoverSchema = {
  query: paginationQuery.extend({ q: z.string().trim().max(60).optional() }),
};

export const slugListSchema = { params: z.object({ slug }), query: paginationQuery };

export const memberParamSchema = { params: z.object({ slug, userId: objectId }) };

export const decideSchema = {
  params: z.object({ slug, userId: objectId }),
  body: z.object({ approve: z.boolean() }).strict(),
};

export const roleSchema = {
  params: z.object({ slug, userId: objectId }),
  body: z.object({ role: z.enum(['owner', 'moderator', 'member']) }).strict(),
};
