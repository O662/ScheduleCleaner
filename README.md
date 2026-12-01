# ScheduleCleaner – Break Planner

Drag a shift on the timeline with your thumb; break and lunch times update instantly.

- **Drag the top/bottom handle** to set start/end (snaps to 15 min).
- **Drag the middle of the shift** to slide the whole shift, keeping its length.
- **Tap above/below the shift** to jump that end there.
- **Quick picks (4h–8h)** set the shift to that many *work* hours from the current start, with lunch added on top (8h → 8h + 30m lunch = 8:30 shift). If the end would pass 11:45 PM, the end stops at 11:45 and the start moves earlier instead.
- Shift length shows as work time + lunch, e.g. `8h + 30m lunch`.
- **Snap points**: the start sticks to 5:45 AM and the end sticks to 11:00 PM (dashed lines). Drag a bit further to get 6:00 or 10:45.
- Your last shift and mode are remembered.

## Rules
| Shift length | Gets |
|---|---|
| Under 6h | 1 break, in the middle |
| 6h – 7h | 2 breaks |
| Over 7h | break, 30m lunch, break |
| Over 8h30 | lunch becomes 1 hour |
| Over 10h | breaks so nobody works more than 2h straight; one of those stops is the 1h lunch |

Work time between breaks is split as evenly as 15-minute steps allow; when it can't be exact, the earlier stretches get the extra 15 minutes.

**Exceptions**
- **Gas Mid**: always 11:00–7:30 → break 1:00, lunch 3:00, break 5:45.
- **SCO**: first break is exactly 2 hours after the shift starts.
- **SCO** ending at 11:00, 11:15 or 11:30 PM → last break at 8:45 PM. Anything between the fixed breaks is spread evenly.

Rules live in [`schedule.js`](schedule.js).

## Hosting
Static site (no build). Enable GitHub Pages on `main` / root. Because `O662.github.io` uses the custom domain `www.malcolmferguson.com`, this repo is served at `https://www.malcolmferguson.com/ScheduleCleaner/`.
