import mongoose from "mongoose";
import Post from "../models/post.model.js";
import User from "../models/user.model.js";
import Notification from "../models/notification.model.js";
import Conversation from "../models/conversation.model.js";
import Message from "../models/message.model.js";
import Report from "../models/report.model.js";
import Session from "../models/session.model.js";
import { destroyImage } from "../config/cloudinaryConfig.js";
import { badRequest, forbidden, notFound } from "../utils/AppError.js";
import { escapeRegex } from "../utils/sanitize.js";
import { hiddenUserIds, isBlockedBetween } from "./blockService.js";
import { releaseUserCommunities } from "./communityService.js";

// Loaded so counts can be computed, but follower/following *lists* never
// leave the server: toPublicProfile reduces them to counts plus whether the
// viewer follows this person.
const PUBLIC_FIELDS = "name pic bio followers following isAccountVerified createdAt";

/** The shape any other signed-in user may see. No email, no follower lists. */
export const toPublicProfile = (user, viewerId) => {
    if (!user) return user;
    const u = typeof user.toObject === "function" ? user.toObject() : user;
    const viewer = viewerId != null ? String(viewerId) : null;
    return {
        _id: u._id,
        name: u.name,
        pic: u.pic ?? "",
        bio: u.bio ?? "",
        isAccountVerified: Boolean(u.isAccountVerified),
        createdAt: u.createdAt,
        followerCount: u.followers?.length ?? 0,
        followingCount: u.following?.length ?? 0,
        isFollowing: viewer != null && (u.followers ?? []).some((id) => String(id) === viewer),
    };
};

export const getUserService = async (userId) => {
    // Explicit field list: the previous `User.findById(userId)` with no
    // projection returned the bcrypt password hash and every OTP field to any
    // caller who knew a user id.
    const user = await User.findById(userId).select(PUBLIC_FIELDS);
    if (!user) throw notFound("User not found");
    return toPublicProfile(user, userId);
};

/**
 * Profile view for another user, including whether the viewer follows them.
 *
 * Someone who has been blocked gets the same 404 as for a missing account, so
 * the profile simply disappears for them. The blocker still sees the profile,
 * flagged `isBlocked`, so they can unblock.
 */
export const getPublicProfileService = async (targetId, viewerId) => {
    const isOther = viewerId != null && targetId.toString() !== viewerId.toString();
    const [user, blockedByTarget, blockedByViewer] = await Promise.all([
        User.findById(targetId).select(`${PUBLIC_FIELDS} deletionScheduledFor`).lean(),
        isOther ? User.exists({ _id: targetId, blocked: viewerId }) : null,
        isOther ? User.exists({ _id: viewerId, blocked: targetId }) : null,
    ]);
    if (!user || blockedByTarget || (isOther && user.deletionScheduledFor)) throw notFound("User not found");

    const postCount = await Post.countDocuments({ author: targetId });

    return {
        ...toPublicProfile(user, viewerId),
        isBlocked: Boolean(blockedByViewer),
        postCount,
        isSelf: viewerId != null && targetId.toString() === viewerId.toString(),
    };
};

/**
 * Update the *caller's own* profile.
 *
 * The old signature was `updateUserService(req.params.id, req.body)`, so the
 * target came from the URL and the payload was unfiltered — any logged-in user
 * could rewrite another account's password, follower list, or verified flag.
 * The id now always comes from the session, and the schema whitelists fields.
 */
export const updateUserService = async (userId, data) => {
    const user = await User.findByIdAndUpdate(userId, data, {
        new: true,
        runValidators: true,
    }).select(PUBLIC_FIELDS);
    if (!user) throw notFound("User not found");
    return user;
};

/**
 * Replace the signed-in user's avatar with a freshly uploaded image.
 *
 * The file has already reached Cloudinary by this point — multer's storage
 * engine streams it there before the handler runs — so `file.path` is the
 * delivered URL and `file.filename` is Cloudinary's public id.
 */
export const updateAvatarService = async (userId, file) => {
    if (!file?.path) throw badRequest("No image was uploaded");

    const user = await User.findById(userId).select(`${PUBLIC_FIELDS} +picPublicId`);
    if (!user) throw notFound("User not found");

    const previousPublicId = user.picPublicId;

    user.pic = file.path;
    user.picPublicId = file.filename ?? "";
    await user.save();

    // After the save, and not awaited: the new avatar is already stored, and
    // tidying up the old one must not delay the response or fail the request.
    if (previousPublicId && previousPublicId !== user.picPublicId) {
        void destroyImage(previousPublicId);
    }

    return user;
};

/** Clear the avatar, deleting the stored file if we own one. */
export const removeAvatarService = async (userId) => {
    const user = await User.findById(userId).select(`${PUBLIC_FIELDS} +picPublicId`);
    if (!user) throw notFound("User not found");

    const previousPublicId = user.picPublicId;

    user.pic = "";
    user.picPublicId = "";
    await user.save();

    // Only ever deletes our own uploads. A picture that came from Google has
    // no public id recorded, so there is nothing here to destroy.
    if (previousPublicId) void destroyImage(previousPublicId);

    return user;
};

export const followUserService = async (userId, followUserId) => {
    if (userId.toString() === followUserId.toString()) {
        throw badRequest("You cannot follow yourself");
    }

    const [user, followUser] = await Promise.all([
        User.findById(userId),
        User.findById(followUserId),
    ]);
    if (!user || !followUser) throw notFound("User not found");
    if (await isBlockedBetween(userId, followUserId)) throw forbidden("You can't follow this account");

    // $addToSet makes the write idempotent, so a double-click cannot push the
    // same id twice and inflate the follower count.
    await Promise.all([
        User.updateOne({ _id: followUserId }, { $addToSet: { followers: user._id } }),
        User.updateOne({ _id: userId }, { $addToSet: { following: followUser._id } }),
    ]);

    return { user, followUser };
};

export const unfollowUserService = async (userId, unfollowUserId) => {
    if (userId.toString() === unfollowUserId.toString()) {
        throw badRequest("You cannot unfollow yourself");
    }

    const [user, unfollowUser] = await Promise.all([
        User.findById(userId),
        User.findById(unfollowUserId),
    ]);
    if (!user || !unfollowUser) throw notFound("User not found");

    await Promise.all([
        User.updateOne({ _id: unfollowUserId }, { $pull: { followers: user._id } }),
        User.updateOne({ _id: userId }, { $pull: { following: unfollowUser._id } }),
    ]);

    return { user, unfollowUser };
};

export const isFollowingService = async (userId, targetId) => {
    const user = await User.findById(userId).select("following");
    if (!user) throw notFound("User not found");
    return user.following.some((id) => id.toString() === targetId.toString());
};

/** Cloudinary public id from a delivery URL (".../upload/v123/folder/name.jpg" -> "folder/name"). */
const publicIdFromUrl = (url = "") => {
    const m = /\/upload\/(?:v\d+\/)?(.+?)\.[a-z0-9]+$/i.exec(url);
    return m ? m[1] : null;
};

/**
 * Permanently erase an account and everything tied to it. Runs when a
 * deletion's grace period ends (deletionService.purgeDueAccounts).
 *
 * Erased: the profile and avatar; their posts (with images), comments and
 * likes; follows and blocks in both directions; direct messages and
 * conversations; notifications; sessions; reports they filed; community
 * memberships (communities they own pass to the next moderator or member,
 * or are deleted if empty).
 *
 * Kept: reports *about* them and moderators' audit entries, which record
 * safety decisions rather than their content.
 */
export const deleteUserService = async (userId) => {
    const user = await User.findById(userId).select("+picPublicId");
    if (!user) throw notFound("User not found");

    const id = new mongoose.Types.ObjectId(userId);

    const posts = await Post.find({ author: id }).select("pic").lean();
    await Promise.all([
        destroyImage(user.picPublicId),
        ...posts.map((p) => destroyImage(publicIdFromUrl(p.pic))),
    ]);

    await releaseUserCommunities(id);

    await Promise.all([
        Session.deleteMany({ user: id }),
        Report.deleteMany({ reporter: id }),
        User.updateMany({ blocked: id }, { $pull: { blocked: id, blockedFollows: { user: id } } }),
        Post.deleteMany({ author: id }),
        Post.updateMany({ likes: id }, { $pull: { likes: id } }),
        Post.updateMany({ "comments.author": id }, { $pull: { comments: { author: id } } }),
        Post.updateMany({ "comments.likes": id }, { $pull: { "comments.$[].likes": id } }),
        User.updateMany({ followers: id }, { $pull: { followers: id } }),
        User.updateMany({ following: id }, { $pull: { following: id } }),
        Notification.deleteMany({ $or: [{ recipient: id }, { actor: id }] }),
        Message.deleteMany({ $or: [{ senderId: id }, { receiverId: id }] }),
        Conversation.deleteMany({ participants: id }),
    ]);

    await user.deleteOne();
    return user;
};

export const getAllUsersService = async ({ page, limit }, viewerId) => {
    // This list feeds "People to follow", so it only offers people worth
    // following: never yourself, staff accounts, suspended accounts or
    // accounts that haven't verified their email (the usual spam source).
    const filter = {
        _id: { $nin: [viewerId, ...(await hiddenUserIds(viewerId))] },
        role: { $ne: "admin" },
        isAccountVerified: true,
        $or: [{ suspendedUntil: null }, { suspendedUntil: { $lte: new Date() } }],
    };
    const [items, total] = await Promise.all([
        User.find(filter)
            .select(PUBLIC_FIELDS)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean(),
        User.countDocuments(filter),
    ]);

    return {
        items: items.map((u) => toPublicProfile(u, viewerId)),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
    };
};

export const searchUsersService = async (query, { page, limit }, excludeId) => {
    const term = escapeRegex(query);
    const hidden = await hiddenUserIds(excludeId);
    // Display name only. Matching on email let anyone list every account on
    // a domain (search "college.edu") and confirm whether an address has an
    // account at all.
    const filter = {
        name: { $regex: term, $options: "i" },
        ...(excludeId ? { _id: { $nin: [excludeId, ...hidden] } } : {}),
    };

    const [items, total] = await Promise.all([
        User.find(filter)
            .select(PUBLIC_FIELDS)
            .skip((page - 1) * limit)
            .limit(limit)
            .lean(),
        User.countDocuments(filter),
    ]);

    return {
        items: items.map((u) => toPublicProfile(u, excludeId)),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
    };
};
