import {
    createCommunity,
    decideRequest,
    deleteCommunity,
    discoverCommunities,
    getCommunity,
    joinCommunity,
    leaveCommunity,
    listMembers,
    listRequests,
    myCommunities,
    removeMember,
    setRole,
    updateCommunity,
} from '../services/communityService.js';
import { communityPostsService } from '../services/postService.js';
import Community from '../models/community.model.js';
import { canReadCommunity } from '../services/communityService.js';
import { forbidden, notFound } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const ok = (res, data, status = 200, extra = {}) => res.status(status).json({ success: true, data, ...extra });

export const create = asyncHandler(async (req, res) => ok(res, await createCommunity(req.user._id, req.body), 201));

export const discover = asyncHandler(async (req, res) => {
    const result = await discoverCommunities(req.user._id, req.validatedQuery);
    res.status(200).json({ success: true, ...result });
});

export const mine = asyncHandler(async (req, res) => ok(res, await myCommunities(req.user._id)));

export const detail = asyncHandler(async (req, res) => ok(res, await getCommunity(req.params.slug, req.user._id)));

export const update = asyncHandler(async (req, res) =>
    ok(res, await updateCommunity(req.params.slug, req.user._id, req.body))
);

export const remove = asyncHandler(async (req, res) => {
    await deleteCommunity(req.params.slug, req.user._id);
    res.status(200).json({ success: true, message: 'Community deleted' });
});

export const join = asyncHandler(async (req, res) => {
    const community = await joinCommunity(req.params.slug, req.user._id);
    const pending = community.membership?.status === 'pending';
    ok(res, community, 200, { message: pending ? 'Request sent' : `You joined ${community.name}` });
});

export const leave = asyncHandler(async (req, res) => ok(res, await leaveCommunity(req.params.slug, req.user._id)));

export const members = asyncHandler(async (req, res) => {
    const result = await listMembers(req.params.slug, req.user._id, req.validatedQuery);
    res.status(200).json({ success: true, ...result });
});

export const requests = asyncHandler(async (req, res) => {
    const result = await listRequests(req.params.slug, req.user._id, req.validatedQuery);
    res.status(200).json({ success: true, ...result });
});

export const decide = asyncHandler(async (req, res) => {
    await decideRequest(req.params.slug, req.user._id, req.params.userId, req.body.approve);
    res.status(200).json({ success: true, message: req.body.approve ? 'Request approved' : 'Request declined' });
});

export const changeRole = asyncHandler(async (req, res) => {
    await setRole(req.params.slug, req.user._id, req.params.userId, req.body.role);
    res.status(200).json({ success: true, message: 'Role updated' });
});

export const removeMemberHandler = asyncHandler(async (req, res) => {
    await removeMember(req.params.slug, req.user._id, req.params.userId);
    res.status(200).json({ success: true, message: 'Member removed' });
});

export const posts = asyncHandler(async (req, res) => {
    const community = await Community.findOne({ slug: req.params.slug }).select('_id').lean();
    if (!community) throw notFound('Community not found');
    if (!(await canReadCommunity(community._id, req.user._id))) {
        throw forbidden('Join this community to see its posts', { code: 'COMMUNITY_PRIVATE' });
    }
    const result = await communityPostsService(community._id, req.user._id, req.validatedQuery);
    res.status(200).json({ success: true, ...result });
});
