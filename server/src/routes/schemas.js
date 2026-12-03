import { z } from 'zod';

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

export const idParam = z.object({ id: objectId });

export const seatId = z.string().trim().toUpperCase().regex(/^[A-Z]{1,2}\d{1,2}$/, 'Invalid seat id');
