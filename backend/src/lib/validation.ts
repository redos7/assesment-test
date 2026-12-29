import { z } from 'zod';
import { SLOT_MINUTES, fromMinutes, toMinutes } from './time.js';

const isRealDateTime = (value: string) => {
  const minutes = toMinutes(value);
  return Number.isFinite(minutes) && fromMinutes(minutes) === value;
};

export const id = z.coerce.number().int().positive();

export const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-05-31.')
  .refine((v) => isRealDateTime(`${v}T00:00`), 'This date does not exist.');

export const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Use a time like 2026-05-31T19:30.')
  .refine(isRealDateTime, 'This time does not exist.')
  .refine(
    (v) => toMinutes(v) % SLOT_MINUTES === 0,
    `Times must fall on a ${SLOT_MINUTES}-minute step.`,
  );
