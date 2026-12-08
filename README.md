# NBA Scores

A simple NBA scores page. It loads data in your browser from ESPN's public JSON endpoints (no API key) and shows times in Mountain Time (Denver).

**Site:** https://douglas278.github.io/nba-scores/

- **Scores:** today's games with team logos, records, score, status (tip time in MT, live with quarter and clock, or Final) and TV/streaming listings. Use the arrows or **Today** to change the day. Denver Nuggets games are highlighted and listed first. Click a game to open a large game-stats panel: the leaders at the top, the quarter-by-quarter line score, the full per-player box score for both teams (starters, bench, did not play, team totals), and team stats side by side. Close it with the Close button, Esc, the backdrop, or the browser Back button.
- **Upcoming:** the next 7 days, grouped by day, with tip times in MT and every broadcast ESPN lists (national, home-team and away-team outlets).
- **Nuggets schedule:** a toggle in Upcoming that lists the Nuggets' remaining games with their broadcasts and marks each one Home or Away.
- **Transactions:** the last 7 days of NBA transactions from ESPN (trades, signings, waivers, two-way and G League assignments, coaching changes), newest first, grouped by date (MT), with each team's logo and abbreviation. Nuggets moves are highlighted, including moves another team lists as involving Denver. A **Nuggets only** toggle (same style as the Upcoming toggle) filters to Nuggets moves; if there are none in the week, it says so and shows the Nuggets' most recent move ESPN lists. ESPN dates each transaction at midnight Pacific, which is the same calendar day in Mountain Time. ESPN's transactions list does not include injury-list moves.

Auto-refresh runs every 30 seconds while a game is live, otherwise every 5 minutes. If a refresh fails or comes back empty, the page keeps showing the last good data and its "last updated" time. The last good data is also saved in the browser (localStorage).

Data sources:
- Scoreboard: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=YYYYMMDD`
- Nuggets schedule: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/7/schedule`
- Game stats panel: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=<id>`
- Transactions: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/transactions?limit=200` (CORS allows browser requests; 200 entries go back several months)

Note: ESPN often leaves out the Nuggets' local TV home, Altitude Sports.

Unofficial page, not affiliated with the NBA or ESPN.
