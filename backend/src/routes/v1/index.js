import express from 'express';

import authRouter from '../authRoutes.js';
import postRouter from '../postRoutes.js';
import userRouter from '../userRoutes.js';
import profileRouter from '../profileRoutes.js';
import messageRouter from '../messageRoutes.js';
import notificationRouter from '../notificationRoutes.js';
import reportRouter from '../reportRoutes.js';
import adminRouter from '../adminRoutes.js';
import { authMiddleware } from '../../middlewares/authMiddleware.js';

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

// Everything below requires a session.
const protectedRoutes = express.Router();
protectedRoutes.use('/post', postRouter);
protectedRoutes.use('/user', userRouter);
protectedRoutes.use('/myProfile', profileRouter);
protectedRoutes.use('/messages', messageRouter);
protectedRoutes.use('/notifications', notificationRouter);
protectedRoutes.use('/reports', reportRouter);
protectedRoutes.use('/admin', adminRouter);

v1.use(authMiddleware, protectedRoutes);

export default v1;
