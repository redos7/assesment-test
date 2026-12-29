import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  port: Number(process.env['PORT'] ?? 3000),
  dbFile: process.env['DB_FILE'] ?? path.join(backendRoot, 'data', 'reservations.db'),
  /** The production build of the Angular app; served by the API process when it exists. */
  webRoot: path.resolve(backendRoot, '..', 'frontend', 'dist', 'frontend', 'browser'),
};
