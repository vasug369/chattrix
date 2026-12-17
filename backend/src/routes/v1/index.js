import express from 'express';

import authRouter from '../authRoutes.js';
import postRouter from '../postRoutes.js';
import userRouter from '../userRoutes.js';
import profileRouter from '../profileRoutes.js';
import messageRouter from '../messageRoutes.js';
import communityRouter from '../communityRoutes.js';
import notificationRouter from '../notificationRoutes.js';
import reportRouter from '../reportRoutes.js';
import adminRouter from '../adminRoutes.js';
import { authMiddleware, restrictPendingDeletion } from '../../middlewares/authMiddleware.js';
import { legalStatus, readLegalDocument } from '../../config/legal.js';

/**
 * The v1 API: every contract that existing clients depend on.
 *
 * Mounted at `/api/v1` and, unchanged, at the unversioned `/api` the live
 * frontend and any integrations already call. v1 only ever gains additive,
 * backward-compatible changes; a change that would break a v1 client goes in v2.
 */
const v1 = express.Router();

// Public
v1.use('/auth', authRouter);
// Which legal documents are published, their versions, the minimum age and
// whether sign-ups are open. The sign-up form reads this before asking for
// consent.
v1.get('/legal', (req, res) => res.status(200).json({ success: true, data: legalStatus() }));
// The document text itself, exactly as checked for publication. Drafts are
// served (marked as drafts) so the pages can show what's coming.
v1.get('/legal/:doc', (req, res) => {
  const doc = readLegalDocument(req.params.doc);
  if (!doc) return res.status(404).json({ success: false, message: 'Not published yet' });
  return res.status(200).json({ success: true, data: doc });
});

// Everything below requires a session.
const protectedRoutes = express.Router();
protectedRoutes.use('/post', postRouter);
protectedRoutes.use('/user', userRouter);
protectedRoutes.use('/myProfile', profileRouter);
protectedRoutes.use('/messages', messageRouter);
protectedRoutes.use('/communities', communityRouter);
protectedRoutes.use('/notifications', notificationRouter);
protectedRoutes.use('/reports', reportRouter);
protectedRoutes.use('/admin', adminRouter);

v1.use(authMiddleware, restrictPendingDeletion, protectedRoutes);

export default v1;
