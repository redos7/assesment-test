import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { Router, type Express } from 'express';
import { z } from 'zod';
import { getAnalytics } from './analytics/analytics.js';
import type { Database } from './db/database.js';
import { ApiError, errorHandler } from './lib/errors.js';
import { daysInRange } from './lib/time.js';
import { id, localDate, localDateTime } from './lib/validation.js';
import { LiveEvents } from './live/live-events.js';
import { getAvailability } from './reservations/availability.js';
import { ReservationsRepository } from './reservations/reservations.repository.js';
import {
  changeStatusSchema,
  createReservationSchema,
  listReservationsSchema,
  updateReservationSchema,
} from './reservations/reservations.schema.js';
import { ReservationsService } from './reservations/reservations.service.js';
import { RestaurantsRepository } from './restaurants/restaurants.repository.js';

export interface AppOptions {
  db: Database;
  live?: LiveEvents;
  /** Injectable so tests can pin the current time. */
  clock?: () => Date;
  webRoot?: string;
}

const availabilitySchema = z
  .object({
    from: localDateTime,
    to: localDateTime,
    excludeReservationId: id.optional(),
  })
  .refine((v) => v.to > v.from, { path: ['to'], message: 'The end must be after the start.' });

const analyticsSchema = z
  .object({ from: localDate, to: localDate, restaurantId: id.optional() })
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'The end must not be before the start.' })
  .refine((v) => daysInRange(v.from, v.to) <= 366, {
    path: ['to'],
    message: 'Choose a period of up to one year.',
  });

export function createApp({
  db,
  live = new LiveEvents(),
  clock = () => new Date(),
  webRoot,
}: AppOptions): Express {
  const restaurants = new RestaurantsRepository(db);
  const reservations = new ReservationsRepository(db);
  const service = new ReservationsService(db, reservations, restaurants, live, clock);

  const api = Router();
  api.use(express.json({ limit: '100kb' }));

  api.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  api.get('/restaurants', (_req, res) => {
    res.json(restaurants.list());
  });

  api.get('/restaurants/:id/availability', (req, res) => {
    const { from, to, excludeReservationId } = availabilitySchema.parse(req.query);
    const restaurant = restaurants.get(id.parse(req.params.id));
    res.json(getAvailability(reservations, restaurant, from, to, excludeReservationId));
  });

  api.get('/reservations', (req, res) => {
    const filter = listReservationsSchema.parse(req.query);
    const { items, total } = reservations.search(filter);
    res.json({ items, total, page: filter.page, pageSize: filter.pageSize });
  });

  api.post('/reservations', (req, res) => {
    const created = service.create(createReservationSchema.parse(req.body));
    res.status(201).location(`/api/reservations/${created.id}`).json(created);
  });

  api.get('/reservations/:id', (req, res) => {
    res.json(service.get(id.parse(req.params.id)));
  });

  api.put('/reservations/:id', (req, res) => {
    res.json(service.update(id.parse(req.params.id), updateReservationSchema.parse(req.body)));
  });

  api.patch('/reservations/:id/status', (req, res) => {
    res.json(service.changeStatus(id.parse(req.params.id), changeStatusSchema.parse(req.body)));
  });

  api.delete('/reservations/:id', (req, res) => {
    const { version } = z.object({ version: z.coerce.number().int() }).parse(req.query);
    service.delete(id.parse(req.params.id), version);
    res.status(204).end();
  });

  api.get('/analytics', (req, res) => {
    res.json(getAnalytics(db, analyticsSchema.parse(req.query)));
  });

  api.get('/events', (req, res) => live.subscribe(req, res));

  api.use((req) => {
    throw new ApiError(404, 'NOT_FOUND', `No such endpoint: ${req.method} ${req.originalUrl}`);
  });

  const app = express();
  app.disable('x-powered-by');
  app.use('/api', api);

  if (webRoot && existsSync(webRoot)) {
    app.use(express.static(webRoot));
    app.get('/{*path}', (_req, res) => res.sendFile(path.join(webRoot, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
