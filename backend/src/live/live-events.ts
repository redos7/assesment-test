import type { Request, Response } from 'express';

export interface ReservationEvent {
  type: 'created' | 'updated' | 'deleted';
  reservationId: number;
  restaurantId: number;
  /** Every service date whose schedule changed: two when a booking moved to another day. */
  serviceDates: string[];
}

const HEARTBEAT_MS = 25_000;

/** Pushes reservation changes to every connected browser over Server-Sent Events. */
export class LiveEvents {
  private readonly clients = new Set<Response>();

  subscribe(req: Request, res: Response): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    this.clients.add(res);
    // Keeps proxies from closing an idle connection.
    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
    req.on('close', () => {
      clearInterval(heartbeat);
      this.clients.delete(res);
    });
  }

  publish(event: ReservationEvent): void {
    const message = `data: ${JSON.stringify(event)}\n\n`;
    for (const client of this.clients) client.write(message);
  }

  closeAll(): void {
    for (const client of this.clients) client.end();
  }
}
