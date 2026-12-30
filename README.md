# CodePulse

Search any GitHub username to see their repositories, languages, activity and a Developer Score, or compare two developers side by side.

**[Live demo](https://vageesha21.github.io/codepulse/)** · Try [octocat](https://vageesha21.github.io/codepulse/?user=octocat) or [octocat vs torvalds](https://vageesha21.github.io/codepulse/?compare=octocat,torvalds)

Built with plain HTML, CSS and JavaScript. No frameworks and no build step.

## Features

**Search a profile**
- Profile card with avatar, bio, location, website, followers and repo count
- **Developer Score** out of 100, with a "How is this calculated?" panel that shows the maths
- Stat cards: total stars, total forks, most used language, account age and average stars per repo
- Language breakdown with progress bars and a doughnut chart
- Bar chart of the top 5 repositories by stars
- Timeline of the 10 most recent public events with relative times ("2 days ago")
- Contribution graph image
- Repository cards sorted by stars or last update, with a "Show more" button

**Compare two developers**
- Both profiles load in parallel with `Promise.all`
- Side-by-side table that highlights the leader in each category and labels it "Leads", so the result never depends on color alone
- Radar chart of each developer's score breakdown

**Polish**
- Recent searches saved as clickable chips (`localStorage`)
- Responses cached for 10 minutes (`sessionStorage`) to stay under GitHub's rate limit
- Shareable links: `?user=octocat` and `?compare=octocat,torvalds` load automatically
- Light and dark themes that follow your system setting and remember your choice
- Friendly messages for unknown users, rate limits, timeouts and being offline
- Responsive layout and keyboard-friendly tabs, with ARIA labels on charts and live regions for results

## Tech stack

- HTML5, CSS3 (Grid, Flexbox, custom properties) and JavaScript (ES modules)
- [Chart.js](https://www.chartjs.org/) 4.4.1 from a CDN for the doughnut, bar and radar charts
- [GitHub REST API](https://docs.github.com/en/rest) for users, repositories and public events
- [ghchart.rshah.org](https://ghchart.rshah.org/) for the contribution graph image
- Git and GitHub Pages

## The Developer Score

Four parts, each worth up to 25 points. Every part grows in a straight line and stops at its cap, so no single number can dominate:

| Part | Counts | Full points at |
|---|---|---|
| Repositories | public repos | 30 |
| Stars earned | total stars | 100 |
| Followers | followers | 50 |
| Recent activity | repos pushed in the last 90 days | 5 |

`points = min(value / cap, 1) × 25`. It's a fun summary of public activity, not a measure of skill.

## Project structure

```
codepulse/
├── index.html    Page structure
├── style.css     Layout, themes and components
├── main.js       App state and event wiring
├── api.js        GitHub requests, error handling and the cache
├── ui.js         Everything that reads or writes the page
├── charts.js     Everything that uses Chart.js
└── utils.js      Formatting, storage helpers, the score formula
```

Modules only depend downward (`main.js` imports `ui.js`, which imports `utils.js`), and `api.js` never touches the page.

## Run it locally

ES modules don't load from a `file://` address, so use a local server:

```bash
git clone https://github.com/Vageesha21/codepulse.git
cd codepulse
python -m http.server 8000
```

Then open http://localhost:8000. In VS Code, the Live Server extension works too.

## Challenges and what I learned

- **The rate limit.** GitHub allows 60 unauthenticated requests per hour per IP, and one search uses three. I cache each response in `sessionStorage` with a 10-minute expiry and trim it to the fields the app uses so it doesn't fill the quota. When the limit is hit, the error says roughly when to try again, using the `x-ratelimit-reset` header.
- **Stale responses.** If you search twice quickly, the first response can arrive second. Each search claims a request number, and a response is ignored if a newer search has started. Compare and Search each have their own counter.
- **`fetch` doesn't throw on 404 or 403.** It only rejects when the request can't complete, so I check `response.status` myself and turn each case into a clear message. A timeout with `AbortController` stops a stalled request from spinning forever.
- **Events have different shapes.** Every event type has its own `payload`. A `switch` with a safe default turns each into a sentence, and nothing assumes a field exists, so a new event type can't break the page.
- **Chart.js and canvas.** A canvas can't be reused, so old charts are destroyed before new ones are drawn. Canvas also can't read CSS variables, so chart colors are read from the current theme on every draw and the charts are redrawn when the theme changes.
- **Comparing unlike numbers.** Followers and repo counts can't share one axis, so the radar chart uses each score part's points out of 25.
- **Refactoring.** Search and Compare once duplicated their analysis, validation and chart cleanup. Pulling those into shared functions meant the two tabs can't disagree, and made the split into modules straightforward.
- **Trusting input.** Usernames from the box or the URL go through the same validation. Text from the API is inserted with `textContent`, never `innerHTML`, and links must be `http` or `https`.

## Known limitations

- GitHub returns at most 100 repositories per request, so stars, forks and languages for very large accounts cover the 100 most recently updated repos. The page says so when this applies.
- The Events API only keeps about 90 days of public activity.
- The contribution graph is an image from a free third-party service, so it can go down and it receives the username.

## Future ideas

- Real contribution data from the GitHub GraphQL API, through a small serverless proxy so the access token stays secret
- Fetch more than 100 repositories with pagination
- Keep search history in the browser's Back button with `pushState`
- A logarithmic scale for the star part of the score, which is fairer to mid-sized accounts
- Unit tests for the score and language functions
- Load Chart.js only when the first chart is needed