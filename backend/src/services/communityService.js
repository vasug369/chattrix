import mongoose from "mongoose";
import Community from "../models/community.model.js";
import Membership from "../models/membership.model.js";
import Post from "../models/post.model.js";
import { badRequest, conflict, forbidden, notFound } from "../utils/AppError.js";
import { escapeRegex } from "../utils/sanitize.js";
import { hiddenUserIds } from "./blockService.js";

const MODERATORS = ["owner", "moderator"];
const RESERVED_SLUGS = new Set(["mine", "new", "create", "discover", "search"]);

const page = (items, total, { page: p, limit }) => ({
    items,
    pagination: { page: p, limit, total, pages: Math.ceil(total / limit) || 1 },
});

const slugify = (name) =>
    name
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "community";

const uniqueSlug = async (name) => {
    const base = slugify(name);
    let slug = RESERVED_SLUGS.has(base) ? `${base}-1` : base;
    for (let n = 2; await Community.exists({ slug }); n += 1) slug = `${base}-${n}`;
    return slug;
};

/** The viewer's membership, or null. */
const membershipOf = (communityId, userId) =>
    Membership.findOne({ community: communityId, user: userId }).lean();

/** Community plus what this viewer may do there. */
const withViewer = (community, membership) => {
    const active = membership?.status === "active";
    const role = active ? membership.role : null;
    const canRead = community.visibility === "public" || active;
    // Who created a private community is member information: don't hand the
    // owner's id to people who can't see inside it.
    // eslint-disable-next-line no-unused-vars
    const { createdBy, __v, ...rest } = community;
    return {
        ...rest,
        ...(canRead ? { createdBy } : {}),
        membership: membership ? { status: membership.status, role: membership.role } : null,
        permissions: {
            canRead,
            canPost: active,
            canModerate: active && MODERATORS.includes(role),
            canManage: role === "owner",
        },
    };
};

const loadBySlug = async (slug) => {
    const community = await Community.findOne({ slug }).lean();
    if (!community) throw notFound("Community not found");
    return community;
};

const requireRole = async (community, userId, roles) => {
    const m = await membershipOf(community._id, userId);
    if (!m || m.status !== "active" || !roles.includes(m.role)) {
        throw forbidden("You don't have permission to do that in this community");
    }
    return m;
};

/* ------------------------------------------------------------------ */
/* Visibility helpers used by the post service                          */
/* ------------------------------------------------------------------ */

/** Ids of communities where `userId` is an active member. */
export const activeCommunityIds = async (userId) =>
    (await Membership.find({ user: userId, status: "active" }).select("community").lean()).map((m) => m.community);

/** Private communities this viewer is NOT in: their posts must not be shown. */
export const hiddenCommunityIds = async (viewerId) => {
    const mine = await activeCommunityIds(viewerId);
    return (
        await Community.find({ visibility: "private", _id: { $nin: mine } }).select("_id").lean()
    ).map((c) => c._id);
};

/** Whether this viewer may read posts in this community. */
export const canReadCommunity = async (communityId, viewerId) => {
    const community = await Community.findById(communityId).select("visibility").lean();
    if (!community) return false;
    if (community.visibility === "public") return true;
    const m = await membershipOf(communityId, viewerId);
    return m?.status === "active";
};

/** Throws unless the user is an active member (used before posting). */
export const assertCanPost = async (communityId, userId) => {
    const m = await membershipOf(communityId, userId);
    if (!m || m.status !== "active") throw forbidden("Join this community to post in it");
};

/** True for the community's owner or moderators. */
export const isModerator = async (communityId, userId) => {
    const m = await membershipOf(communityId, userId);
    return Boolean(m && m.status === "active" && MODERATORS.includes(m.role));
};

/* ------------------------------------------------------------------ */
/* Communities                                                          */
/* ------------------------------------------------------------------ */

export const createCommunity = async (userId, { name, description = "", visibility = "public", joinPolicy = "open" }) => {
    const community = await Community.create({
        name,
        description,
        visibility,
        // A private community can't be open to anyone who clicks Join.
        joinPolicy: visibility === "private" ? "approval" : joinPolicy,
        slug: await uniqueSlug(name),
        createdBy: userId,
        memberCount: 1,
    });
    const membership = await Membership.create({ community: community._id, user: userId, role: "owner", status: "active" });
    return withViewer(community.toObject(), membership.toObject());
};

/** Find communities by name or description, most members first. */
export const discoverCommunities = async (viewerId, { q, page: p, limit }) => {
    const filter = q ? { $or: [{ name: { $regex: escapeRegex(q), $options: "i" } }, { description: { $regex: escapeRegex(q), $options: "i" } }] } : {};
    const [items, total] = await Promise.all([
        Community.find(filter).sort({ memberCount: -1, createdAt: -1 }).skip((p - 1) * limit).limit(limit).lean(),
        Community.countDocuments(filter),
    ]);
    const mine = await Membership.find({ user: viewerId, community: { $in: items.map((c) => c._id) } }).lean();
    const byCommunity = new Map(mine.map((m) => [String(m.community), m]));
    return page(items.map((c) => withViewer(c, byCommunity.get(String(c._id)))), total, { page: p, limit });
};

/** Communities the viewer belongs to (and requests still waiting). */
export const myCommunities = async (viewerId) => {
    const memberships = await Membership.find({ user: viewerId }).sort({ updatedAt: -1 }).lean();
    const communities = await Community.find({ _id: { $in: memberships.map((m) => m.community) } }).lean();
    const byId = new Map(communities.map((c) => [String(c._id), c]));
    const items = memberships
        .filter((m) => byId.has(String(m.community)))
        .map((m) => withViewer(byId.get(String(m.community)), m));
    return {
        active: items.filter((c) => c.membership.status === "active"),
        pending: items.filter((c) => c.membership.status === "pending"),
    };
};

export const getCommunity = async (slug, viewerId) => {
    const community = await loadBySlug(slug);
    const m = await membershipOf(community._id, viewerId);
    const result = withViewer(community, m);
    if (result.permissions.canModerate) {
        result.pendingCount = await Membership.countDocuments({ community: community._id, status: "pending" });
    }
    return result;
};

export const updateCommunity = async (slug, userId, data) => {
    const community = await loadBySlug(slug);
    await requireRole(community, userId, ["owner"]);
    const next = { ...data };
    const visibility = next.visibility ?? community.visibility;
    if (visibility === "private") next.joinPolicy = "approval";
    const updated = await Community.findByIdAndUpdate(community._id, next, { new: true, runValidators: true }).lean();
    return withViewer(updated, await membershipOf(community._id, userId));
};

/** Delete a community, its memberships and its posts. Owner only. */
export const deleteCommunity = async (slug, userId) => {
    const community = await loadBySlug(slug);
    await requireRole(community, userId, ["owner"]);
    await Promise.all([
        Post.deleteMany({ community: community._id }),
        Membership.deleteMany({ community: community._id }),
        Community.deleteOne({ _id: community._id }),
    ]);
};

/* ------------------------------------------------------------------ */
/* Membership                                                           */
/* ------------------------------------------------------------------ */

export const joinCommunity = async (slug, userId) => {
    const community = await loadBySlug(slug);
    const existing = await membershipOf(community._id, userId);
    if (existing) throw conflict(existing.status === "pending" ? "Your request is already waiting" : "You're already a member");

    const instant = community.visibility === "public" && community.joinPolicy === "open";
    await Membership.create({ community: community._id, user: userId, role: "member", status: instant ? "active" : "pending" });
    if (instant) await Community.updateOne({ _id: community._id }, { $inc: { memberCount: 1 } });
    return getCommunity(slug, userId);
};

/** Leave, or withdraw a request. The owner must hand over or delete first. */
export const leaveCommunity = async (slug, userId) => {
    const community = await loadBySlug(slug);
    const m = await membershipOf(community._id, userId);
    if (!m) throw badRequest("You're not a member of this community");
    if (m.role === "owner") {
        throw badRequest("Owners can't leave. Make someone else the owner, or delete the community.");
    }
    await Membership.deleteOne({ _id: m._id });
    if (m.status === "active") await Community.updateOne({ _id: community._id }, { $inc: { memberCount: -1 } });
    return getCommunity(slug, userId);
};

const listPeople = async (community, viewerId, status, pagination) => {
    const hidden = await hiddenUserIds(viewerId);
    const filter = { community: community._id, status, user: { $nin: hidden } };
    const [rows, total] = await Promise.all([
        Membership.find(filter)
            .sort({ role: 1, createdAt: 1 })
            .skip((pagination.page - 1) * pagination.limit)
            .limit(pagination.limit)
            .populate("user", "name pic")
            .lean(),
        Membership.countDocuments(filter),
    ]);
    const order = { owner: 0, moderator: 1, member: 2 };
    const items = rows
        .filter((r) => r.user)
        .sort((a, b) => order[a.role] - order[b.role])
        .map((r) => ({ _id: r.user._id, name: r.user.name, pic: r.user.pic ?? "", role: r.role, since: r.createdAt }));
    return page(items, total, pagination);
};

export const listMembers = async (slug, viewerId, pagination) => {
    const community = await loadBySlug(slug);
    if (!(await canReadCommunity(community._id, viewerId))) throw forbidden("Only members can see who's in this community");
    return listPeople(community, viewerId, "active", pagination);
};

export const listRequests = async (slug, viewerId, pagination) => {
    const community = await loadBySlug(slug);
    await requireRole(community, viewerId, MODERATORS);
    return listPeople(community, viewerId, "pending", pagination);
};

export const decideRequest = async (slug, moderatorId, userId, approve) => {
    const community = await loadBySlug(slug);
    await requireRole(community, moderatorId, MODERATORS);
    const m = await Membership.findOne({ community: community._id, user: userId, status: "pending" });
    if (!m) throw notFound("No pending request from that person");
    if (approve) {
        m.status = "active";
        await m.save();
        await Community.updateOne({ _id: community._id }, { $inc: { memberCount: 1 } });
    } else {
        await m.deleteOne();
    }
};

/** Owner: make someone a moderator, back to member, or the new owner. */
export const setRole = async (slug, ownerId, userId, role) => {
    const community = await loadBySlug(slug);
    await requireRole(community, ownerId, ["owner"]);
    if (String(ownerId) === String(userId)) throw badRequest("Choose another member");
    const m = await Membership.findOne({ community: community._id, user: userId, status: "active" });
    if (!m) throw notFound("That person isn't a member");
    if (role === "owner") {
        // Handing over: the previous owner stays on as a moderator.
        await Membership.updateOne({ community: community._id, user: ownerId }, { $set: { role: "moderator" } });
    }
    m.role = role;
    await m.save();
};

/** Remove a member. Moderators can remove members; only the owner can remove moderators. */
export const removeMember = async (slug, actorId, userId) => {
    const community = await loadBySlug(slug);
    const actor = await requireRole(community, actorId, MODERATORS);
    const m = await Membership.findOne({ community: community._id, user: userId });
    if (!m) throw notFound("That person isn't a member");
    if (m.role === "owner") throw forbidden("The owner can't be removed");
    if (m.role === "moderator" && actor.role !== "owner") throw forbidden("Only the owner can remove a moderator");
    await m.deleteOne();
    if (m.status === "active") await Community.updateOne({ _id: community._id }, { $inc: { memberCount: -1 } });
};

/* ------------------------------------------------------------------ */
/* Account erasure                                                      */
/* ------------------------------------------------------------------ */

/**
 * When an account is erased: drop its memberships, and pass each community it
 * owned to the longest-serving moderator, else member. A community left with
 * nobody is deleted with its posts.
 */
export const releaseUserCommunities = async (userId) => {
    const id = new mongoose.Types.ObjectId(String(userId));
    const memberships = await Membership.find({ user: id }).lean();
    for (const m of memberships) {
        await Membership.deleteOne({ _id: m._id });
        if (m.status === "active") await Community.updateOne({ _id: m.community }, { $inc: { memberCount: -1 } });
        if (m.role !== "owner") continue;
        const heir =
            (await Membership.findOne({ community: m.community, status: "active", role: "moderator" }).sort({ createdAt: 1 })) ??
            (await Membership.findOne({ community: m.community, status: "active" }).sort({ createdAt: 1 }));
        if (heir) {
            heir.role = "owner";
            await heir.save();
        } else {
            await Promise.all([
                Post.deleteMany({ community: m.community }),
                Membership.deleteMany({ community: m.community }),
                Community.deleteOne({ _id: m.community }),
            ]);
        }
    }
};

/** Name and slug for showing "in <community>" on posts. */
export const COMMUNITY_CHIP_FIELDS = "name slug visibility";
