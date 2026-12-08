# NBA Scores

A simple NBA scores page. It loads data in your browser from ESPN's public JSON endpoints (no API key) and shows times in Mountain Time (Denver).

**Site:** https://douglas278.github.io/nba-scores/

- **Scores:** today's games with team logos, records, score, status (tip time in MT, live with quarter and clock, or Final) and TV/streaming listings. Use the arrows or **Today** to change the day. Denver Nuggets games are highlighted and listed first. Click a game to open a large game-stats panel: the leaders at the top, the quarter-by-quarter line score, the full per-player box score for both teams (starters, bench, did not play, team totals), and team stats side by side. Close it with the Close button, Esc, the backdrop, or the browser Back button.
- **Upcoming:** all remaining scheduled games, grouped by day, with tip times in MT and every broadcast ESPN lists (national, home-team and away-team outlets). It loads one calendar month at a time (ESPN's scoreboard accepts `dates=YYYYMM`); the next month loads when you scroll near the bottom or tap **Load more**, until the end of the scheduled season.
- **Nuggets schedule:** a toggle in Upcoming that lists the Nuggets' remaining games with their broadcasts and marks each one Home or Away.
- **Transactions:** every NBA transaction ESPN lists (back to the start of the calendar year: trades, signings, waivers, two-way and G League assignments, coaching changes), newest first, grouped by date (MT), with each team's logo and abbreviation. Nuggets moves are highlighted, including moves another team lists as involving Denver. A **Nuggets only** toggle (same style as the Upcoming toggle) filters to Nuggets moves. ESPN dates each transaction at midnight Pacific, which is the same calendar day in Mountain Time. ESPN's transactions list does not include injury-list moves.

- **News:** recent ESPN NBA news, newest first: headline, short description, image thumbnail (with a play icon for video clips), published time in MT ("2h ago · Tue, Dec 8, 11:39 AM MT") and the author. Clicking a story opens the full article or video on ESPN in a new tab. An **All / Nuggets only** toggle uses ESPN's Nuggets news feed (`?team=7`). ESPN tags league-wide roundups such as power rankings and mock drafts with every team, so Nuggets only leaves those out unless the story says "Nuggets" or "Denver". In All, stories about the Nuggets are highlighted.
- **Team and player panels:** team names and logos are clickable everywhere they appear (score cards, game panel, line score, team stats, leaders, upcoming, transactions, and team chips on news stories). A click opens a large team panel with the record, conference and division standing, win %, games back, streak, home/road/last-10 records and head coach, plus the full roster (number, position, age, height, weight, experience, injury status). Clicking a player (roster, box score rows, leaders) opens a player panel with headshot, team, number, position, height, weight, age and birthdate, birthplace, college, draft, experience, current-season and career averages (GP, MIN, PTS, REB, AST, STL, BLK, FG%, 3P%, FT%) and the last five games. Panels stack (player over team over game panel); Close, Esc, the backdrop and Back each close only the top panel.

Auto-refresh runs every 30 seconds while a game is live, otherwise every 5 minutes (the News tab refreshes every 12 minutes). If a refresh fails or comes back empty, the page keeps showing the last good data and its "last updated" time. The last good data is also saved in the browser (localStorage).

Data sources:
- Scoreboard: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=YYYYMMDD`
- Nuggets schedule: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/7/schedule`
- Game stats panel: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=<id>`
- Transactions: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/transactions?limit=1000` (CORS allows browser requests; one request returns the whole feed)
- Upcoming by month: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=YYYYMM&limit=1000`
- Team panel: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/{id}/roster` and standings `https://site.web.api.espn.com/apis/v2/sports/basketball/nba/standings?level=3`
- Player panel: `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/{id}` (bio) and `.../athletes/{id}/overview` (season averages and recent games)
- News: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news?limit=50` and Nuggets news: `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/news?limit=50&team=7` (CORS allows browser requests)

Note: ESPN often leaves out the Nuggets' local TV home, Altitude Sports.

Unofficial page, not affiliated with the NBA or ESPN.
