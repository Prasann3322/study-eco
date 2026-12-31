import type { Request, Response, NextFunction } from 'express';
import { getAuth } from 'firebase-admin/auth';

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const header = req.headers.authorization;

    if (!header?.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }

    const token = header.slice(7);
    const decodedToken = await getAuth().verifyIdToken(token);

    res.locals.firebaseUser = decodedToken;

    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}