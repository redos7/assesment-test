import { ComponentRef, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Restaurants } from '../core/restaurants';
import { Drawer } from '../reservation/drawer';
import { reservation, restaurant } from '../testing';
import { Timeline } from './timeline';

describe('Timeline', () => {
  let fixture: ComponentFixture<Timeline>;
  let component: ComponentRef<Timeline>;
  const blocks = () =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.block'));

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: Restaurants, useValue: { selected: signal(restaurant) } }],
    });
    fixture = TestBed.createComponent(Timeline);
    component = fixture.componentRef;
    component.setInput('restaurant', restaurant);
    component.setInput('date', '2026-06-10');
    component.setInput('now', '2026-06-10T18:00');
  });

  it('places reservations by time and leaves out those that gave their table back', async () => {
    component.setInput('reservations', [
      reservation({
        startsAt: '2026-06-10T12:00',
        endsAt: '2026-06-10T17:30',
        status: 'completed',
      }),
      reservation({ id: 2, status: 'cancelled' }),
      reservation({ id: 3, status: 'no_show' }),
    ]);
    await fixture.whenStable();
    expect(blocks()).toHaveLength(1);
    expect(blocks()[0].style.left).toBe('0%');
    expect(blocks()[0].style.width).toContain('50%');
    expect(blocks()[0].dataset['state']).toBe('completed');
  });

  it('marks late parties as time passes and opens them on click', async () => {
    const party = reservation();
    component.setInput('reservations', [party]);
    await fixture.whenStable();
    expect(blocks()[0].dataset['state']).toBe('booked');

    component.setInput('now', '2026-06-10T19:20');
    await fixture.whenStable();
    expect(blocks()[0].dataset['state']).toBe('late');
    expect(blocks()[0].textContent).toContain('20 min late');

    blocks()[0].click();
    expect(TestBed.inject(Drawer).state()).toEqual({ mode: 'edit', reservation: party });
  });

  it('shows the current time only on the running day', async () => {
    component.setInput('reservations', []);
    await fixture.whenStable();
    const now = () => (fixture.nativeElement as HTMLElement).querySelector('.now');
    expect(now()?.textContent).toContain('18:00');
    component.setInput('date', '2026-06-11');
    await fixture.whenStable();
    expect(now()).toBeNull();
  });

  it('highlights the parties that are at the table now, with the time they have left', async () => {
    component.setInput('reservations', [
      reservation({ status: 'seated', startsAt: '2026-06-10T17:00', endsAt: '2026-06-10T18:45' }),
      reservation({ id: 2, tableId: 2, startsAt: '2026-06-10T18:00' }),
      reservation({ id: 3, startsAt: '2026-06-10T19:00' }),
    ]);
    await fixture.whenStable();
    const current = () => blocks().filter((block) => block.classList.contains('current'));
    expect(current().map((block) => block.querySelector('.caption')?.textContent)).toEqual([
      '45 min left · 2 guests',
      'Due now · 2 guests',
    ]);

    component.setInput('now', '2026-06-10T18:50');
    await fixture.whenStable();
    expect(current()[0].textContent).toContain('5 min over');

    component.setInput('date', '2026-06-11');
    await fixture.whenStable();
    expect(current()).toHaveLength(0);
  });
});
