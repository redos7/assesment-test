import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, ResourceRef, Signal, inject, linkedSignal } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { LiveUpdates } from './live-updates';
import { Reservation, ReservationInput, Status } from './models';

/** A failed request, with a message that is ready to show to the employee. */
export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function toFailure(error: unknown): ApiFailure {
  if (error instanceof ApiFailure) return error;
  if (error instanceof HttpErrorResponse && error.error?.error?.message) {
    return new ApiFailure(error.error.error.code, error.error.error.message);
  }
  return new ApiFailure(
    'UNREACHABLE',
    'The reservation server is not responding. Check the connection and try again.',
  );
}

/** Keeps the last loaded value while the next one is on its way, so the page does not flash. */
export function keepLatest<T>(resource: ResourceRef<T | undefined>): Signal<T | undefined> {
  return linkedSignal<T | undefined, T | undefined>({
    source: () => (resource.hasValue() ? resource.value() : undefined),
    computation: (current, previous) => current ?? previous?.value,
  });
}

@Injectable({ providedIn: 'root' })
export class ReservationsApi {
  private readonly http = inject(HttpClient);
  private readonly live = inject(LiveUpdates);

  get(id: number): Promise<Reservation> {
    return this.send(this.http.get<Reservation>(`/api/reservations/${id}`));
  }

  async create(input: ReservationInput): Promise<Reservation> {
    const created = await this.send(this.http.post<Reservation>('/api/reservations', input));
    this.changed('created', created, [created.serviceDate]);
    return created;
  }

  async update(before: Reservation, input: ReservationInput): Promise<Reservation> {
    const after = await this.send(
      this.http.put<Reservation>(`/api/reservations/${before.id}`, {
        ...input,
        version: before.version,
      }),
    );
    this.changed('updated', after, [before.serviceDate, after.serviceDate]);
    return after;
  }

  async setStatus(
    reservation: Reservation,
    status: Status,
    billCents?: number,
  ): Promise<Reservation> {
    const updated = await this.send(
      this.http.patch<Reservation>(`/api/reservations/${reservation.id}/status`, {
        status,
        billCents,
        version: reservation.version,
      }),
    );
    this.changed('updated', updated, [updated.serviceDate]);
    return updated;
  }

  async delete(reservation: Reservation): Promise<void> {
    await this.send(
      this.http.delete(`/api/reservations/${reservation.id}`, {
        params: { version: reservation.version },
      }),
    );
    this.changed('deleted', reservation, [reservation.serviceDate]);
  }

  private async send<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      throw toFailure(error);
    }
  }

  private changed(
    type: 'created' | 'updated' | 'deleted',
    { id, restaurantId }: Reservation,
    serviceDates: string[],
  ) {
    this.live.announce({ type, reservationId: id, restaurantId, serviceDates });
  }
}
