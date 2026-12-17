import User from '../models/user.model.js';
import Membership from '../models/membership.model.js';
import Post from '../models/post.model.js';
import Message from '../models/message.model.js';
import { notFound } from '../utils/AppError.js';

const person = (u) => (u ? { id: String(u._id), name: u.name } : null);

/**
 * Everything a user has put into Chattrix, for the free data export.
 *
 * Only the user's own content: their account, posts, comments and the messages
 * they sent. Other people's messages and comments are their data, not this
 * user's, so they are not included. Secrets (password hash, OTPs, token
 * version, Google id) are never selected.
 */
export const buildExport = async (userId) => {
  const user = await User.findById(userId)
    .select('name email bio pic authProviders isAccountVerified createdAt followers following blocked consent deletionRequestedAt deletionScheduledFor')
    .populate('followers following blocked', 'name')
    .lean();
  if (!user) throw notFound('User not found');

  const [posts, commented, sent] = await Promise.all([
    Post.find({ author: userId }).sort({ createdAt: -1 }).lean(),
    Post.find({ 'comments.author': userId }, { comments: 1 }).lean(),
    Message.find({ senderId: userId }).sort({ createdAt: -1 }).populate('receiverId', 'name').lean(),
  ]);

  const comments = commented.flatMap((p) =>
    p.comments
      .filter((c) => String(c.author) === String(userId))
      .map((c) => ({ postId: String(p._id), content: c.content, createdAt: c.createdAt })),
  );

  return {
    exportVersion: 1,
    exportedAt: new Date().toISOString(),
    account: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      bio: user.bio,
      pic: user.pic,
      authProviders: user.authProviders,
      emailVerified: user.isAccountVerified,
      createdAt: user.createdAt,
      // What was agreed to at sign-up (age, document versions, timestamps).
      consent: user.consent ?? null,
      deletionRequestedAt: user.deletionRequestedAt ?? null,
      deletionScheduledFor: user.deletionScheduledFor ?? null,
    },
    following: (user.following ?? []).map(person),
    followers: (user.followers ?? []).map(person),
    blocked: (user.blocked ?? []).map(person),
    communities: (await Membership.find({ user: userId }).populate('community', 'name slug').lean())
      .filter((m) => m.community)
      .map((m) => ({ name: m.community.name, slug: m.community.slug, role: m.role, status: m.status, since: m.createdAt })),
    posts: posts.map((p) => ({
      id: String(p._id),
      title: p.title,
      content: p.content,
      pic: p.pic,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt ?? null,
      likeCount: p.likes?.length ?? 0,
      commentCount: p.comments?.length ?? 0,
    })),
    comments,
    messagesSent: sent.map((m) => ({
      id: String(m._id),
      to: person(m.receiverId),
      message: m.message,
      sentAt: m.createdAt,
      readAt: m.readAt,
    })),
  };
};

export default buildExport;
