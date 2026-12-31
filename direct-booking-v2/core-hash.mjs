import { createHash } from 'node:crypto';
export const hash = s => createHash('sha256').update(s).digest('hex');
