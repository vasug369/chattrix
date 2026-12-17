import {
    commentPostService,
    createPostService,
    deletePostService,
    feedPostsService,
    getPostByIdService,
    getPostsService,
    getUserPostsService,
    likersService,
    searchPostsService,
    toggleCommentLikeService,
    toggleLikeService,
    updatePostService,
} from '../services/postService.js';
import { notify, removeNotification } from '../services/notificationService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { postLabel } from '../utils/postLabel.js';
import { assertCanPost } from '../services/communityService.js';
import { badRequest } from '../utils/AppError.js';
import { cloudinaryEnabled } from '../config/cloudinaryConfig.js';

export const createPost = asyncHandler(async (req, res) => {
    // `author` comes from the session, never the body — validation strips any
    // client-supplied author so a caller cannot post as somebody else.
    const postData = { ...req.body, author: req.user._id };

    if (req.file) {
        if (!cloudinaryEnabled) throw badRequest('Image uploads are not configured on this server');
        postData.pic = req.file.path;
    }

    if (postData.community) await assertCanPost(postData.community, req.user._id);
    else delete postData.community;

    const newPost = await createPostService(postData);
    const populated = await newPost.populate([
        { path: 'author', select: 'name pic' },
        { path: 'community', select: 'name slug visibility' },
    ]);
    res.status(201).json({ success: true, data: populated });
});

export const getPosts = asyncHandler(async (req, res) => {
    const result = await getPostsService(req.validatedQuery, req.user._id);
    res.status(200).json({ success: true, ...result });
});

export const getPostById = asyncHandler(async (req, res) => {
    const post = await getPostByIdService(req.params.id, req.user._id);
    res.status(200).json({ success: true, data: post });
});

export const updatePost = asyncHandler(async (req, res) => {
    const updated = await updatePostService(req.params.id, req.user._id, req.body);
    res.status(200).json({ success: true, data: updated });
});

export const deletePost = asyncHandler(async (req, res) => {
    await deletePostService(req.params.id, req.user._id);
    res.status(200).json({ success: true, message: 'Post deleted successfully' });
});

export const getMyPosts = asyncHandler(async (req, res) => {
    const result = await getUserPostsService(req.user._id, req.validatedQuery);
    res.status(200).json({ success: true, ...result });
});

export const getUserPosts = asyncHandler(async (req, res) => {
    const result = await getUserPostsService(req.params.userId, req.validatedQuery, req.user._id);
    res.status(200).json({ success: true, ...result });
});

export const likePost = asyncHandler(async (req, res) => {
    const { post, liked, likeCount } = await toggleLikeService(req.params.postId, req.user._id);

    if (liked) {
        await notify({
            recipient: post.author,
            actor: req.user._id,
            type: 'like',
            post: post._id,
            preview: postLabel(post),
        });
    } else {
        // Withdraw the notification too, so an unliked post stops nagging.
        await removeNotification({
            recipient: post.author,
            actor: req.user._id,
            type: 'like',
            post: post._id,
        });
    }

    res.status(200).json({
        success: true,
        message: liked ? 'Post liked' : 'Like removed',
        data: { liked, likeCount, likes: post.likes },
    });
});

export const commentPost = asyncHandler(async (req, res) => {
    const { post, comment, parent } = await commentPostService(
        req.params.postId,
        req.user,
        req.body.content,
        req.body.parentId
    );

    const postAuthor = String(post.author._id ?? post.author);
    const preview = comment.content.slice(0, 140);
    // A reply tells the person replied to; the post's author hears about it
    // as a comment unless they are that person.
    if (parent) {
        await notify({ recipient: parent.author, actor: req.user._id, type: 'reply', post: post._id, preview });
    }
    if (!parent || String(parent.author) !== postAuthor) {
        await notify({ recipient: postAuthor, actor: req.user._id, type: 'comment', post: post._id, preview });
    }

    res.status(201).json({ success: true, data: post });
});

export const likeComment = asyncHandler(async (req, res) => {
    const { post, comment, liked, likes } = await toggleCommentLikeService(
        req.params.postId,
        req.params.commentId,
        req.user._id
    );
    const target = { recipient: comment.author, actor: req.user._id, type: 'comment_like', post: post._id };
    if (liked) await notify({ ...target, preview: comment.content.slice(0, 140) });
    else await removeNotification(target);

    res.status(200).json({
        success: true,
        message: liked ? 'Comment liked' : 'Like removed',
        data: { liked, likeCount: likes.length, likes },
    });
});

export const postLikers = asyncHandler(async (req, res) => {
    const users = await likersService(req.params.postId, req.user._id, req.params.commentId);
    res.status(200).json({ success: true, data: users });
});

export const feedPosts = asyncHandler(async (req, res) => {
    const result = await feedPostsService(req.user._id, req.validatedQuery);
    res.status(200).json({ success: true, ...result });
});

export const searchPosts = asyncHandler(async (req, res) => {
    const { q, ...pagination } = req.validatedQuery;
    const result = await searchPostsService(q, pagination, req.user._id);
    res.status(200).json({ success: true, ...result });
});
