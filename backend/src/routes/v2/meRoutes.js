import express from 'express';
import { exportMyData } from '../../controllers/exportController.js';
import { exportLimiter } from '../../middlewares/rateLimiters.js';
import { validate } from '../../middlewares/validate.js';
import { exportSchema } from '../../validation/export.schema.js';

const meRouter = express.Router();

meRouter.get('/export', exportLimiter, validate(exportSchema), exportMyData);

export default meRouter;
