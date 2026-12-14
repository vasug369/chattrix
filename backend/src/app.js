import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';

import env, { normalizeOrigin } from './config/env.js';
import v1 from './routes/v1/index.js';
import v2 from './routes/v2/index.js';
import { apiVersion } from './middlewares/apiVersion.js';

import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { apiLimiter } from './middlewares/rateLimiters.js';
import { originCheck } from './middlewares/originCheck.js';

const app = express();

// Behind Render/Vercel proxies, so rate limiting sees the real client IP.
app.set('trust proxy', 1);

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

// A body limit: without one, a single request could buffer unbounded JSON.
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

app.use(
    cors({
        // Reflect only allow-listed origins. `credentials: true` with a
        // wildcard origin is rejected by browsers anyway, so an unknown origin
        // gets no CORS headers rather than a permissive one.
        origin(origin, callback) {
            // Normalised on both sides: the configured list is cleaned at boot,
            // and the incoming header is cleaned here, so a stray trailing
            // slash or a difference in case cannot silently reject a legitimate
            // origin.
            if (!origin) return callback(null, true);
            return callback(null, env.corsOrigins.includes(normalizeOrigin(origin)));
        },
        credentials: true,
        // Lets browser code read which API version answered (see apiVersion.js).
        exposedHeaders: ['API-Version'],
    })
);

app.use('/api', apiLimiter);
app.use('/api', originCheck);

app.get('/api/health', (req, res) => {
    res.status(200).json({ success: true, status: 'ok', uptime: process.uptime() });
});

// Versioned API. v2 is v1 plus Phase 2 routes; both share one set of services.
// The unversioned /api stays an alias of v1 for the live frontend and any
// existing integrations, so introducing versions breaks no client.
app.use('/api/v2', apiVersion('2'), v2, notFoundHandler);
app.use('/api/v1', apiVersion('1'), v1, notFoundHandler);
app.use('/api', apiVersion('1'), v1);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
