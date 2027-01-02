---
status: accepted
---

# Each provider picks its own data method; nothing is fetched live per visit

elfe now shows several providers (Edinburgh Leisure, Midlothian Snowsports, climbing walls), and their data differs: some publish live spaces as JSON, some a weekly HTML timetable, some only opening hours. So each provider's adapter uses one of three methods. **Cache and refresh on request** (fresh for minutes, refetched only when a visitor asks and the copy is old) is for live spaces: Edinburgh Leisure, the Snowsports timetable. A **daily cron (04:23, 05:00, 05:30 and 05:45 UTC, a call per source so each fits the free plan) writing to D1** is for data that is heavy to fetch or changes slowly: Snowsports courses (22 requests), the Climbing Hangar timetable, Alien Rock's Bookwhen events. A **weekly snapshot committed to the repo** (a script and a workflow that opens a PR, like `venues.json`) is for pages too heavy to parse inside a Worker: Eden Rock's classes, read from ~1.5 MB Wix pages. A **hand-kept file** is for venues that only publish opening hours or don't allow scraping: opening hours of all the climbing walls, Hillend open practice.

Theatres, cinemas and museums need a page per show, ~230 in all, more than a Worker run's 50 subrequests. A daily GitHub job wrote their rows until January 2027; now the 04:23 UTC cron reads each site in a call of its own to `elfe-daily`, so they're fetched from London like the rest.

## Considered Options

- **Fetch live on every visit**: rejected. Edinburgh Leisure's firewall answers 403 after ~10 quick requests, and the Workers free plan allows at most 50 subrequests per request; Edinburgh Leisure alone uses 17–23 per day view, so live fetches from more providers don't fit.
- **One method for everything**: rejected. Caching alone would make some visitors wait for 22 course requests; cron alone would show spaces up to a day old.

## Consequences

- A failed cron run keeps the last good data; a venue not refreshed for 48 h shows "may be out of date".
- Hand-kept hours show the date they were last checked and a link to the venue, because they go stale silently (holiday hours).
- Before an adapter scrapes a site, check its robots.txt; pages it disallows are never fetched, and the venue goes into the hand-kept file or is left out.
- For theatres and cinemas robots.txt alone decides (the owner's decision, December 2026; before that a venue's terms of use could rule it out, and some do restrict reuse). In return we store facts only (title, times, age rating, genre, length, price, booking link), never descriptions, images or cast, always link to the venue to book, and remove a venue that objects.
