import { rateLimit } from 'express-rate-limit';

export const aiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,

  keyGenerator: (_req, res) => {
    return res.locals.firebaseUser.uid;
  },

  standardHeaders: 'draft-7',
  legacyHeaders: false,

  message: {
    error: 'Too many AI requests. Please try again in a minute.'
  }
});