import express from 'express';
import * as c from '../controllers/communityController.js';
import { requireVerifiedEmail } from '../middlewares/authMiddleware.js';
import { writeLimiter } from '../middlewares/rateLimiters.js';
import { validate } from '../middlewares/validate.js';
import {
    createCommunitySchema,
    decideSchema,
    discoverSchema,
    memberParamSchema,
    roleSchema,
    slugListSchema,
    slugParamSchema,
    updateCommunitySchema,
} from '../validation/community.schema.js';

const communityRouter = express.Router();

// Discover and membership lists
communityRouter.get('/', validate(discoverSchema), c.discover);
communityRouter.get('/mine', c.mine);
// Creating a community needs a verified email, like posting does.
communityRouter.post('/', writeLimiter, requireVerifiedEmail, validate(createCommunitySchema), c.create);

// One community
communityRouter.get('/:slug', validate(slugParamSchema), c.detail);
communityRouter.patch('/:slug', writeLimiter, validate(updateCommunitySchema), c.update);
communityRouter.delete('/:slug', writeLimiter, validate(slugParamSchema), c.remove);
communityRouter.get('/:slug/posts', validate(slugListSchema), c.posts);

// Membership
communityRouter.post('/:slug/join', writeLimiter, validate(slugParamSchema), c.join);
communityRouter.post('/:slug/leave', writeLimiter, validate(slugParamSchema), c.leave);
communityRouter.get('/:slug/members', validate(slugListSchema), c.members);
communityRouter.delete('/:slug/members/:userId', writeLimiter, validate(memberParamSchema), c.removeMemberHandler);
communityRouter.patch('/:slug/members/:userId/role', writeLimiter, validate(roleSchema), c.changeRole);
communityRouter.get('/:slug/requests', validate(slugListSchema), c.requests);
communityRouter.post('/:slug/requests/:userId', writeLimiter, validate(decideSchema), c.decide);

export default communityRouter;
