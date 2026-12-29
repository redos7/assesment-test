import { z } from 'zod';
import { id, localDate, localDateTime } from '../lib/validation.js';

export const statuses = ['booked', 'seated', 'completed', 'cancelled', 'no_show'] as const;
export type Status = (typeof statuses)[number];

const reservationFields = z.object({
  tableId: id,
  startsAt: localDateTime,
  endsAt: localDateTime,
  partySize: z.number().int().min(1, 'A party needs at least one guest.').max(100),
  guestName: z.string().trim().min(1, 'Enter the guest’s name.').max(120),
  guestPhone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[+\d\s().-]*$/, 'A phone number can only contain digits, spaces and + ( ) - .')
    .default(''),
  notes: z.string().trim().max(1000).default(''),
  serviceIds: z
    .array(id)
    .max(50)
    .default([])
    .transform((ids) => [...new Set(ids)]),
});

export const createReservationSchema = reservationFields;

/** `version` is the one the employee was looking at; a mismatch means someone else saved first. */
export const updateReservationSchema = reservationFields.extend({ version: z.number().int() });

export const changeStatusSchema = z
  .object({
    status: z.enum(statuses),
    version: z.number().int(),
    billCents: z.number().int().min(0).max(100_000_00).optional(),
  })
  .refine((v) => v.status !== 'completed' || v.billCents !== undefined, {
    path: ['billCents'],
    message: 'Enter the final bill to complete the reservation.',
  });

export const listReservationsSchema = z.object({
  restaurantId: id.optional(),
  /** A single day; shorthand for `from` = `to`. */
  date: localDate.optional(),
  from: localDate.optional(),
  to: localDate.optional(),
  status: z
    .string()
    .transform((v) => v.split(','))
    .pipe(z.array(z.enum(statuses)))
    .optional(),
  q: z.string().trim().max(120).optional(),
  /** `past` is over by the restaurant's clock; `upcoming` is still to come or still at the table. */
  period: z.enum(['past', 'upcoming']).optional(),
  order: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
});

export type ReservationInput = z.infer<typeof createReservationSchema>;
export type ReservationUpdate = z.infer<typeof updateReservationSchema>;
export type StatusChange = z.infer<typeof changeStatusSchema>;
export type ReservationFilter = z.infer<typeof listReservationsSchema>;
