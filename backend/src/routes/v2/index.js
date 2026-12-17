import express from 'express';

import v1 from '../v1/index.js';
import meRouter from './meRoutes.js';
import { authMiddleware } from '../../middlewares/authMiddleware.js';

/**
 * The v2 API: Phase 2 (launch readiness).
 *
 * v2 is v1 plus the routes below. Routes registered here take precedence, so a
 * v2 contract that differs from v1 is declared here and v1 stays untouched;
 * anything not redefined falls through to the shared v1 router. Both versions
 * call the same services, so business logic is never duplicated per version —
 * only the HTTP contract (paths, request and response shapes) differs.
 */
const v2 = express.Router();

v2.use('/me', authMiddleware, meRouter);

v2.use(v1);

export default v2;
