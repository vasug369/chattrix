import Post from "../models/post.model.js";
import User from "../models/user.model.js";
import { forbidden, notFound } from "../utils/AppError.js";
import { escapeRegex } from "../utils/sanitize.js";
import { hiddenUserIds, isBlockedBetween } from "./blockService.js";
import { activeCommunityIds, canReadCommunity, hiddenCommunityIds, isModerator } from "./communityService.js";

const AUTHOR_FIELDS = "name pic";
const COMMUNITY_FIELDS = "name slug visibility";

/**
 * What every post list must exclude for this viewer: authors hidden by
 * blocks or pending deletion, and private communities they aren't in.
 */
const visibility = async (viewerId) => {
    const [hidden, hiddenCommunities] = await Promise.all([hiddenUserIds(viewerId), hiddenCommunityIds(viewerId)]);
    return {
        hidden,
        filter: { author: { $nin: hidden }, community: { $nin: hiddenCommunities } },
    };
};

/** Drop comments written by anyone in `hidden` (blocked in either direction). */
const withoutHiddenComments = (post, hidden) => {
    if (!hidden.length || !post.comments?.length) return post;
    const ids = new Set(hidden.map(String));
    return { ...post, comments: post.comments.filter((c) => !ids.has(String(c.author))) };
};

/** Consistent shape for every paginated list the API returns. */
const paginate = async (query, { page, limit }, countFilter, hidden = []) => {
    const [items, total] = await Promise.all([
        query
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .populate("author", AUTHOR_FIELDS)
            .populate("community", COMMUNITY_FIELDS)
            .lean(),
        Post.countDocuments(countFilter),
    ]);

    return {
        items: items.map((p) => withoutHiddenComments(p, hidden)),
        pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
    };
};

const emptyPage = ({ page, limit }) => ({ items: [], pagination: { page, limit, total: 0, pages: 1 } });

/**
 * Load a post the viewer is allowed to see. Blocked either way, or in a
 * private community they aren't in, reads as missing.
 */
const findVisiblePost = async (postId, viewerId) => {
    const post = await Post.findById(postId);
    if (!post || (await isBlockedBetween(viewerId, post.author))) throw notFound("Post not found");
    if (post.community && !(await canReadCommunity(post.community, viewerId))) throw notFound("Post not found");
    return post;
};

/** Posts in one community, for anyone allowed to read it. */
export const communityPostsService = async (communityId, viewerId, pagination) => {
    const hidden = await hiddenUserIds(viewerId);
    const filter = { community: communityId, author: { $nin: hidden } };
    return paginate(Post.find(filter), pagination, filter, hidden);
};

export const createPostService = (data) => Post.create(data);

export const getPostByIdService = async (postId, viewerId) => {
    const post = await findVisiblePost(postId, viewerId);
    await post.populate([{ path: "author", select: AUTHOR_FIELDS }, { path: "community", select: COMMUNITY_FIELDS }]);
    return withoutHiddenComments(post.toJSON(), await hiddenUserIds(viewerId));
};

export const getPostsService = async (pagination, viewerId) => {
    // An empty result is a legitimate empty feed, not an error. The previous
    // implementation threw 'No posts found', which surfaced as a 500.
    const { hidden, filter } = await visibility(viewerId);
    return paginate(Post.find(filter), pagination, filter, hidden);
};

/**
 * Load a post and assert the caller owns it.
 *
 * updatePost and deletePost previously took only an id, so any authenticated
 * user could edit or delete any post in the database just by knowing its id.
 */
const assertOwnership = async (postId, userId) => {
    const post = await Post.findById(postId);
    if (!post) throw notFound("Post not found");
    if (post.author.toString() !== userId.toString()) {
        throw forbidden("You can only modify your own posts");
    }
    return post;
};

export const updatePostService = async (postId, userId, data) => {
    const post = await assertOwnership(postId, userId);
    Object.assign(post, data, { updatedAt: new Date() });
    await post.save();
    return post.populate("author", AUTHOR_FIELDS);
};

/** The author can delete; so can a moderator of the post's community. */
export const deletePostService = async (postId, userId) => {
    const post = await Post.findById(postId);
    if (!post) throw notFound("Post not found");
    const own = post.author.toString() === userId.toString();
    if (!own && !(post.community && (await isModerator(post.community, userId)))) {
        throw forbidden("You can only modify your own posts");
    }
    await post.deleteOne();
    return post;
};

/** A user's posts; empty when the viewer and author have blocked each other. */
export const getUserPostsService = async (userId, pagination, viewerId) => {
    if (viewerId && (await isBlockedBetween(viewerId, userId))) return emptyPage(pagination);
    const { hidden, filter: visible } = await visibility(viewerId);
    const filter = { author: userId, community: visible.community };
    return paginate(Post.find(filter), pagination, filter, hidden);
};

/** A comment on a post the viewer can see; hidden authors read as missing. */
const findVisibleComment = async (post, commentId, viewerId) => {
    const comment = post.comments.id(commentId);
    if (!comment) throw notFound("Comment not found");
    const hidden = new Set((await hiddenUserIds(viewerId)).map(String));
    if (hidden.has(String(comment.author))) throw notFound("Comment not found");
    return comment;
};

/**
 * Add a comment, or a reply when `parentId` is given. Replies are one level
 * deep, as on Instagram: replying to a reply attaches to its top-level
 * comment.
 */
export const commentPostService = async (postId, user, content, parentId = null) => {
    const post = await findVisiblePost(postId, user._id);

    let parent = null;
    if (parentId) {
        parent = await findVisibleComment(post, parentId, user._id);
        if (parent.parent) parent = post.comments.id(parent.parent) ?? parent;
    }

    post.comments.push({
        author: user._id,
        content,
        name: user.name,
        parent: parent?._id ?? null,
        createdAt: new Date(),
    });
    await post.save();

    return {
        post: await post.populate("author", AUTHOR_FIELDS),
        comment: post.comments[post.comments.length - 1],
        parent,
    };
};

export const toggleCommentLikeService = async (postId, commentId, userId) => {
    const post = await findVisiblePost(postId, userId);
    const comment = await findVisibleComment(post, commentId, userId);

    const id = userId.toString();
    const alreadyLiked = comment.likes.some((likeId) => likeId.toString() === id);
    if (alreadyLiked) {
        comment.likes = comment.likes.filter((likeId) => likeId.toString() !== id);
    } else {
        comment.likes.push(userId);
    }
    await post.save();

    return { post, comment, liked: !alreadyLiked, likes: comment.likes };
};

/**
 * Who liked a post (or one of its comments), for anyone who can see it.
 * Blocked accounts and accounts pending deletion are left out, newest first.
 */
export const likersService = async (postId, viewerId, commentId = null) => {
    const post = await findVisiblePost(postId, viewerId);
    const ids = commentId ? (await findVisibleComment(post, commentId, viewerId)).likes : post.likes;
    const hidden = new Set((await hiddenUserIds(viewerId)).map(String));
    const visible = ids.map(String).filter((id) => !hidden.has(id)).reverse();
    const users = await User.find({ _id: { $in: visible } }).select("name pic").lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));
    return visible.map((id) => byId.get(id)).filter(Boolean);
};

export const toggleLikeService = async (postId, userId) => {
    const post = await findVisiblePost(postId, userId);

    const id = userId.toString();
    const alreadyLiked = post.likes.some((likeId) => likeId.toString() === id);

    if (alreadyLiked) {
        post.likes = post.likes.filter((likeId) => likeId.toString() !== id);
    } else {
        post.likes.push(userId);
    }
    await post.save();

    return { post, liked: !alreadyLiked, likeCount: post.likes.length };
};

/**
 * Posts from everyone the user follows, newest first.
 *
 * The previous version looped over `following` issuing one query per followed
 * user and pushed each result *array* into an accumulator — so the endpoint
 * returned an array of arrays in follow order, not a merged chronological
 * feed, and did N round-trips. One `$in` query replaces it.
 */
export const feedPostsService = async (userId, pagination) => {
    const user = await User.findById(userId).select("following");
    if (!user) throw notFound("User not found");

    // People you follow, your own posts, and posts in communities you've
    // joined. A followed person's post in a private community you aren't in
    // stays out.
    const authorIds = [...user.following, user._id];
    const [{ hidden, filter: visible }, joined] = await Promise.all([visibility(userId), activeCommunityIds(userId)]);
    const filter = {
        $and: [
            visible,
            { $or: [{ author: { $in: authorIds } }, { community: { $in: joined } }] },
        ],
    };

    return paginate(Post.find(filter), pagination, filter, hidden);
};

export const searchPostsService = async (searchQuery, pagination, viewerId) => {
    // Escaped: raw user input reaching $regex is both a ReDoS vector and a way
    // to match every document with '.*'.
    const term = escapeRegex(searchQuery);
    const { hidden, filter: visible } = await visibility(viewerId);
    const filter = {
        ...visible,
        $or: [
            { title: { $regex: term, $options: "i" } },
            { content: { $regex: term, $options: "i" } },
        ],
    };

    return paginate(Post.find(filter), pagination, filter, hidden);
};
