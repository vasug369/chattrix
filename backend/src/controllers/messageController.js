import { postLabel } from '../utils/postLabel.js';
import { canReadCommunity } from '../services/communityService.js';
import Conversation from '../models/conversation.model.js';
import Message from '../models/message.model.js';
import Post from '../models/post.model.js';
import User from '../models/user.model.js';
// Imported from the realtime module rather than server.js — importing the
// server pulled in a listen() call and a DB connection as a side effect.
import { emitToUser } from '../realtime/socket.js';
import { hiddenUserIds, isBlockedBetween } from '../services/blockService.js';
import { notify } from '../services/notificationService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { badRequest, forbidden, notFound } from '../utils/AppError.js';

export const sendMessage = asyncHandler(async (req, res) => {
    const { message, replyToPostId } = req.body;
    const { id: receiverId } = req.params;
    const senderId = req.user._id;

    if (receiverId === senderId.toString()) throw badRequest('You cannot message yourself');

    // The previous handler never checked the recipient existed, so a bogus id
    // created a dangling conversation that no one could ever open.
    const receiver = await User.findById(receiverId).select('_id name');
    if (!receiver) throw notFound('Recipient not found');
    if (await isBlockedBetween(senderId, receiverId)) throw forbidden("You can't message this account");

    // Reply privately only works on the recipient's own posts; anything else
    // would let a sender attach someone else's post title to a DM.
    let replyTo;
    if (replyToPostId) {
        const post = await Post.findById(replyToPostId).select('author title content community');
        const readable = post && (!post.community || (await canReadCommunity(post.community, senderId)));
        if (!readable || String(post.author) !== String(receiverId)) {
            throw badRequest('You can only reply privately to one of their posts');
        }
        replyTo = { post: post._id, title: postLabel(post) };
    }

    let conversation = await Conversation.findOne({
        participants: { $all: [senderId, receiverId], $size: 2 },
    });
    if (!conversation) {
        conversation = await Conversation.create({ participants: [senderId, receiverId] });
    }

    const newMessage = await Message.create({ senderId, receiverId, message, replyTo });
    conversation.messages.push(newMessage._id);
    await conversation.save();

    emitToUser(receiverId, 'newMessage', newMessage.toJSON());

    await notify({
        recipient: receiverId,
        actor: senderId,
        type: 'message',
        preview: message.slice(0, 140),
    });

    res.status(201).json({ success: true, data: newMessage });
});

export const getMessages = asyncHandler(async (req, res) => {
    const { id: userToChatId } = req.params;
    const myId = req.user._id;
    const { page, limit } = req.validatedQuery;

    const filter = {
        $or: [
            { senderId: myId, receiverId: userToChatId },
            { senderId: userToChatId, receiverId: myId },
        ],
    };

    // Query Message directly instead of populating the conversation's id array:
    // that array grows unboundedly and was loaded in full on every open.
    const [messages, total] = await Promise.all([
        Message.find(filter)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit)
            .lean(),
        Message.countDocuments(filter),
    ]);

    // Opening a thread marks the other side's messages as read.
    const unread = await Message.updateMany(
        { senderId: userToChatId, receiverId: myId, readAt: null },
        { $set: { readAt: new Date() } }
    );
    if (unread.modifiedCount > 0) {
        emitToUser(userToChatId, 'messagesRead', { by: myId.toString() });
    }

    res.status(200).json({
        success: true,
        items: messages.reverse(), // oldest-first for rendering
        pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
    });
});

export const getUsersForSidebar = asyncHandler(async (req, res) => {
    const myId = req.user._id;

    // Only people we've actually exchanged a message with — this used to
    // return every user on the platform, which made "Messages" a directory
    // of the whole userbase instead of an inbox. Starting a first-ever
    // conversation now happens from a profile's Message button instead.
    const conversations = await Conversation.find({ participants: myId })
        .select('participants')
        .lean();
    // Conversations with blocked accounts (either direction) leave the inbox.
    const hidden = new Set((await hiddenUserIds(myId)).map(String));
    const otherIds = conversations
        .map((c) => c.participants.find((p) => p.toString() !== myId.toString()))
        .filter((id) => id && !hidden.has(id.toString()));

    const users = await User.find({ _id: { $in: otherIds } })
        .select('name pic bio')
        .lean();

    // The latest message per conversation, for the inbox preview line and
    // most-recent-first ordering. One aggregate for the whole inbox.
    const latest = await Message.aggregate([
        { $match: { $or: [{ senderId: myId }, { receiverId: myId }] } },
        { $sort: { createdAt: -1 } },
        {
            $group: {
                _id: { $cond: [{ $eq: ['$senderId', myId] }, '$receiverId', '$senderId'] },
                message: { $first: '$message' },
                createdAt: { $first: '$createdAt' },
                senderId: { $first: '$senderId' },
            },
        },
    ]);
    const latestByUser = new Map(latest.map((m) => [m._id.toString(), m]));

    // Per-conversation unread counts, in one aggregate rather than one query
    // per user.
    const unreadCounts = await Message.aggregate([
        { $match: { receiverId: myId, readAt: null } },
        { $group: { _id: '$senderId', count: { $sum: 1 } } },
    ]);
    const unreadBySender = new Map(unreadCounts.map((r) => [r._id.toString(), r.count]));

    const items = users
        .map((u) => {
            const last = latestByUser.get(u._id.toString());
            return {
                ...u,
                unreadCount: unreadBySender.get(u._id.toString()) ?? 0,
                lastMessage: last
                    ? {
                          text: last.message.slice(0, 120),
                          createdAt: last.createdAt,
                          fromMe: last.senderId.toString() === myId.toString(),
                      }
                    : null,
            };
        })
        .sort((a, b) => new Date(b.lastMessage?.createdAt ?? 0) - new Date(a.lastMessage?.createdAt ?? 0));

    res.status(200).json({ success: true, items });
});
