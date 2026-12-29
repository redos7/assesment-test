# Restaurant reservations

An internal tool for restaurant staff to manage reservations in real time and see how each
restaurant and table performs over time. Angular 22 front end, Node.js and TypeScript API, SQLite.

[![Demo: booking a table, a refused double booking, two employees working live, free tables, analytics and search](docs/demo.gif)](docs/demo.mp4)

Full-quality version: [demo.mp4](docs/demo.mp4) (2 minutes, no sound).

## Run it

You need Node.js 22.22.3 or newer (the version Angular 22 requires). There is no database to install.

```bash
npm install
```

```bash
npm run dev
```

Open <http://localhost:4200>. The first start creates the database and fills it with three
restaurants, 180 days of history and three weeks of upcoming bookings, all relative to today.

| Command                          | What it does                                                         |
| -------------------------------- | -------------------------------------------------------------------- |
| `npm run dev`                    | API on port 3000 and Angular on port 4200, both reloading on changes |
| `npm run build` then `npm start` | Production build, served by the API on <http://localhost:3000>       |
| `npm test`                       | Backend and frontend tests                                           |
| `npm run seed`                   | Resets the database to fresh demo data                               |

`npm start` reads two optional environment variables: `PORT` and `DB_FILE`.

## What it does

| Requirement                                             | Where                                                                                                                         |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Reserve a table for X people, for a period, with extras | **New reservation**, or click a free slot on the timeline. Only tables and services that are free can be picked               |
| List of tables and information by time                  | **Tables**: who has each table at a given time, how long free tables stay free, which services are left                       |
| See all reservations per day                            | **Day**: a timeline per table or a list, with current parties highlighted and guests in the room per half hour                |
| Historical data                                         | **Analytics**: reservations and revenue per restaurant, revenue per table, trend, extras. **Reservations**: search everything |
| CRUD reservations                                       | Click any reservation to edit, seat, bill, cancel or delete it                                                                |
| Real time                                               | Changes by one employee appear on every open screen without a refresh                                                         |

![The day view: one row per table, with seated, booked and completed parties](docs/day.png)

![Analytics: totals, comparison per restaurant, trend and revenue per table](docs/analytics.png)

## Decisions worth knowing

**No double bookings.** The API checks availability and writes in one transaction that holds the
write lock. Database triggers enforce the same rule, so it holds even if the API check is bypassed.

**Services can run out.** There is one magician per restaurant and a limited number of special
waiters. The limit applies to how many parties use a service _at the same moment_, not to how many
bookings overlap.

**The VIP room and the table area belong to the table.** The assignment lists them with the additional
services, but a guest cannot book the VIP room and sit on the terrace. Picking a table in an area adds
that area's fee.

**Revenue is money received.** It is the food and drink bill plus extras, counted when a reservation is
completed. Prices are copied to the reservation when booking, so a later price change does not rewrite
history.

**Two employees, one reservation.** Every reservation has a version. Saving over a colleague's change is
refused, with the option to load the latest version.

**Times are the restaurant's wall clock.** 19:00 means 19:00 at the restaurant, wherever the browser is.
A booking at 00:15 belongs to the previous evening's service (see Bar Tonnara, open until 01:00).

**Status changes can be undone.** Hosts tap the wrong button. Restoring a cancelled booking checks that
its table is still free. Completed reservations must be reopened before they can be edited or deleted,
because they are revenue history.

**SQLite through Node's built-in driver.** It keeps setup to one command, with no server and no native
module to compile. Node still labels the driver experimental. All SQL lives in the repository classes
and `analytics.ts`, so moving to PostgreSQL is contained; there an exclusion constraint would replace the
triggers.

## API

| Method and path                              | Purpose                                                                        |
| -------------------------------------------- | ------------------------------------------------------------------------------ |
| `GET /api/restaurants`                       | Restaurants with areas, tables and services                                    |
| `GET /api/restaurants/:id/availability`      | Tables and services for `from`–`to`                                            |
| `GET /api/reservations`                      | Filter by `restaurantId`, `date`, `from`, `to`, `status`, `q`, `period`; paged |
| `POST /api/reservations`                     | Create                                                                         |
| `GET`, `PUT`, `DELETE /api/reservations/:id` | Read, update, delete; writes need the current `version`                        |
| `PATCH /api/reservations/:id/status`         | Seat, complete with `billCents`, cancel, no-show or undo                       |
| `GET /api/analytics`                         | Totals and breakdowns for `from`–`to`, optionally for one `restaurantId`       |
| `GET /api/events`                            | Live changes as Server-Sent Events                                             |

Errors look like `{ "error": { "code": "TABLE_TAKEN", "message": "Table 4 is taken 19:00–20:30 by Maya Cohen." } }`.
The message is written for the employee and shown as is.

## Code layout

```
backend/src
  reservations/   booking rules, availability, status changes, SQL
  analytics/      aggregate queries
  restaurants/    restaurants, areas, tables and services
  live/           Server-Sent Events
  db/             schema, connection and demo data
frontend/src/app
  day/  tables/  all-reservations/  analytics/    one folder per screen
  reservation/                                    the panel to create and edit
  core/                                           API client, live updates, time and pricing
  shared/                                         small reusable components
```

## Not included

- **Sign-in and roles.** Anyone who can open the tool can use it. A real deployment needs staff accounts,
  and should record who made each change.
- **Managing restaurants, tables and prices.** They come from `backend/src/db/seed.ts`.
- **Joining tables** for a party larger than the largest table.
- **Several API processes.** Live updates are sent from memory, so running more than one instance needs a
  shared channel such as Redis.
