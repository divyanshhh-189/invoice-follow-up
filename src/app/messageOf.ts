import { DataError } from '../data';

/** Data errors carry messages written for people. Anything else gets the fallback. */
export const messageOf = (error: unknown, fallback: string) => (error instanceof DataError ? error.message : fallback);
