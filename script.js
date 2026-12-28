const API_URL = "https://api.github.com/users/";
const REQUEST_TIMEOUT_MS = 10000;
const PAGE_SIZE = 6;       // repos shown at first, and added per "Show more" click
const MAX_REPOS = 100;     // the most GitHub returns in one request
const TOP_LANGUAGES = 5;   // languages shown in the statistics
const TOP_STARRED = 5;     // repos shown in the bar chart

// Recent activity: fetch a few extra events, then show the newest 10 that are usable
const ACTIVITY_FETCH = 30;
const ACTIVITY_COUNT = 10;

// Contribution graph image (third-party service). The color is a hex code without "#".
const GRAPH_URL = "https://ghchart.rshah.org/";
const GRAPH_COLOR = "3ddc97";
const GRAPH_NOTE =
  "Image from ghchart.rshah.org, a free third-party service. It receives the username when your browser loads the image.";

// Developer Score: four parts, each worth up to 25 points (4 x 25 = 100).
// Each part grows in a straight line and stops growing at its cap.
const POINTS_PER_PART = 25;
const ACTIVITY_DAYS = 90;
const SCORE_PARTS = [
  { key: "repos", label: "Repositories", unit: "public repos", cap: 30 },
  { key: "stars", label: "Stars earned", unit: "total stars", cap: 100 },
  { key: "followers", label: "Followers", unit: "followers", cap: 50 },
  {
    key: "activity",
    label: "Recent activity",
    unit: `repos pushed in the last ${ACTIVITY_DAYS} days`,
    cap: 5,
  },
];

// Highest tier first: find() returns the first one the score reaches
const SCORE_TIERS = [
  { min: 80, label: "Standout" },
  { min: 60, label: "Strong" },
  { min: 40, label: "Established" },
  { min: 20, label: "Growing" },
  { min: 0, label: "Getting started" },
];

// Compare mode: the rows that get a winner. Each one says how to read its number
// from a developer object and how to display it.
const COMPARE_METRICS = [
  {
    label: "Followers",
    getValue: (dev) => Number(dev.user.followers) || 0,
    format: (value) => formatNumber(value),
  },
  {
    label: "Total stars",
    getValue: (dev) => dev.insights.totalStars,
    format: (value) => formatNumber(value),
  },
  {
    label: "Public repos",
    getValue: (dev) => dev.totalRepos,
    format: (value) => formatNumber(value),
  },
  {
    label: "Developer Score",
    getValue: (dev) => dev.score,
    format: (value) => `${value} / 100`,
  },
];

// One color pair per developer (A, then B): a solid line and a see-through fill
const COMPARE_STYLES = [
  { line: "#3ddc97", fill: "rgba(61, 220, 151, 0.22)" },
  { line: "#5ab0ff", fill: "rgba(90, 176, 255, 0.22)" },
];

// Chart colors (readable on the dark background)
const CHART_COLORS = ["#3ddc97", "#5ab0ff", "#f0b429", "#ff7b72", "#b794f6"];
const OTHER_COLOR = "#6b7684";

// GitHub usernames: letters, numbers and single hyphens, up to 39 characters
const USERNAME_PATTERN = /^[a-z\d](?:[a-z\d-]{0,38})$/i;

// Tabs
const tabList = document.getElementById("tab-list");
const tabSearch = document.getElementById("tab-search");
const tabCompare = document.getElementById("tab-compare");
const panelSearch = document.getElementById("panel-search");
const panelCompare = document.getElementById("panel-compare");
const TABS = [
  { tab: tabSearch, panel: panelSearch },
  { tab: tabCompare, panel: panelCompare },
];

// Search tab
const form = document.getElementById("search-form");
const input = document.getElementById("username");
const searchButton = form.querySelector("button");
const message = document.getElementById("empty-state");
const grid = document.getElementById("card-grid");

const insightsSection = document.getElementById("insights");
const scoreValue = document.getElementById("score-value");
const scoreTier = document.getElementById("score-tier");
const scoreBarFill = document.getElementById("score-bar-fill");
const scoreInfo = document.getElementById("score-info");
const scoreInfoButton = document.getElementById("score-info-button");
const scorePanel = document.getElementById("score-panel");
const scoreParts = document.getElementById("score-parts");
const insightGrid = document.getElementById("insight-grid");
const insightsNote = document.getElementById("insights-note");

const languagesSection = document.getElementById("languages");
const languageList = document.getElementById("language-list");
const languageNote = document.getElementById("language-note");

const chartsSection = document.getElementById("charts");
const languageCard = document.getElementById("language-card");
const languageCanvas = document.getElementById("language-chart");
const starsCard = document.getElementById("stars-card");
const starsWrap = document.getElementById("stars-wrap");
const starsCanvas = document.getElementById("stars-chart");
const starsEmpty = document.getElementById("stars-empty");
const chartNote = document.getElementById("chart-note");

const activitySection = document.getElementById("activity");
const activityMessage = document.getElementById("activity-message");
const timeline = document.getElementById("timeline");
const activityNote = document.getElementById("activity-note");

const graphSection = document.getElementById("graph");
const graphFrame = document.getElementById("graph-frame");
const graphImage = document.getElementById("graph-image");
const graphNote = document.getElementById("graph-note");

const reposSection = document.getElementById("repos");
const reposMessage = document.getElementById("repos-message");
const sortField = document.getElementById("sort-field");
const sortSelect = document.getElementById("repo-sort");
const repoGrid = document.getElementById("repo-grid");
const repoNote = document.getElementById("repo-note");
const showMoreButton = document.getElementById("show-more");

// Compare tab
const compareForm = document.getElementById("compare-form");
const compareInputs = [
  document.getElementById("compare-a"),
  document.getElementById("compare-b"),
];
const compareButton = document.getElementById("compare-button");
const compareMessage = document.getElementById("compare-message");
const compareResults = document.getElementById("compare-results");
const compareSummary = document.getElementById("compare-summary");
const compareProfiles = document.getElementById("compare-profiles");
const compareHead = document.getElementById("compare-head");
const compareBody = document.getElementById("compare-body");
const compareNote = document.getElementById("compare-note");
const compareChartCard = document.getElementById("compare-chart-card");
const compareCanvas = document.getElementById("compare-chart");
const compareChartNote = document.getElementById("compare-chart-note");

// Each tab counts its own searches, so a slow Search can't overwrite a newer Compare
let latestRequest = 0;
let latestCompare = 0;

// Profile and repository state (Search tab)
let profile = null;
let repos = [];
let totalPublicRepos = 0;
let sortMode = "stars";
let visibleCount = PAGE_SIZE;

// Chart instances (kept so they can be destroyed before new ones are drawn)
let languageChart = null;
let starsChart = null;
let compareChart = null;
let chartDefaultsSet = false;

// An error whose message is safe and friendly to show to the user
class AppError extends Error {}

/* ---------- Small helpers ---------- */

// Returns trimmed text, or "" for null, undefined and non-strings
function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

// "  @octocat " -> "octocat"
function cleanUsername(value) {
  return cleanText(value).replace(/^@/, "");
}

// Returns an error message for a bad username, or "" when it is fine.
// Search and Compare both use this, so the rules live in one place.
function validateUsername(username, emptyMessage) {
  if (!username) return emptyMessage;
  if (!USERNAME_PATTERN.test(username)) {
    return "Enter a valid GitHub username (letters, numbers and hyphens only).";
  }
  return "";
}

// Returns a safe http(s) URL, or null. Blocks things like "javascript:..."
function getSafeUrl(value) {
  const text = cleanText(value);
  if (!text) return null;

  const withProtocol = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withProtocol);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch (error) {
    return null;
  }
}

function formatNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString() : "0";
}

function formatDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function pluralize(count, singular, plural) {
  return count === 1 ? singular : plural;
}

// "2026-12-25T10:00:00Z" -> "2 days ago". Future dates (a wrong clock) say "just now".
function timeAgo(isoString) {
  const then = Date.parse(isoString);
  if (Number.isNaN(then)) return "";

  const seconds = Math.floor((Date.now() - then) / 1000);
  if (seconds < 60) return "just now";

  // Biggest unit first: the first one that fits at least once wins
  const units = [
    ["year", 365 * 24 * 60 * 60],
    ["month", 30 * 24 * 60 * 60],
    ["week", 7 * 24 * 60 * 60],
    ["day", 24 * 60 * 60],
    ["hour", 60 * 60],
    ["minute", 60],
  ];

  for (const [name, size] of units) {
    const value = Math.floor(seconds / size);
    if (value >= 1) return `${value} ${pluralize(value, name, `${name}s`)} ago`;
  }
  return "just now";
}

/* ---------- Fetching ---------- */

function rateLimitMessage(response) {
  // GitHub sends the reset time as seconds since 1970. The header can be missing.
  const reset = Number(response.headers.get("x-ratelimit-reset"));

  if (reset) {
    const minutes = Math.max(1, Math.ceil((reset * 1000 - Date.now()) / 60000));
    return `GitHub's request limit was reached. Try again in about ${minutes} ${pluralize(
      minutes,
      "minute",
      "minutes"
    )}.`;
  }
  return "GitHub's request limit was reached. Wait a few minutes and try again.";
}

// One function for every API call, so error handling lives in one place
async function fetchJson(url, notFoundMessage) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(url, { signal: controller.signal });
  } catch (error) {
    // fetch() only throws when the request never completed
    if (error.name === "AbortError") {
      throw new AppError("GitHub is taking too long to respond. Try again in a moment.");
    }
    throw new AppError("Couldn't reach GitHub. Check your internet connection and try again.");
  } finally {
    clearTimeout(timer);
  }

  // fetch() does NOT throw on 404 or 403, so check the status ourselves
  if (response.status === 404) {
    throw new AppError(notFoundMessage);
  }
  if (response.status === 403 || response.status === 429) {
    throw new AppError(rateLimitMessage(response));
  }
  if (!response.ok) {
    throw new AppError(`GitHub returned an error (${response.status}). Try again later.`);
  }

  try {
    return await response.json();
  } catch (error) {
    throw new AppError("GitHub sent a response that couldn't be read. Try again.");
  }
}

// The same wording for every "no such user" error, whichever request finds out first
function notFoundMessage(username) {
  return `No GitHub user named "${username}". Check the spelling and try again.`;
}

function fetchUser(username) {
  return fetchJson(`${API_URL}${encodeURIComponent(username)}`, notFoundMessage(username));
}

async function fetchRepos(username) {
  const data = await fetchJson(
    `${API_URL}${encodeURIComponent(username)}/repos?per_page=${MAX_REPOS}&sort=updated`,
    notFoundMessage(username)
  );
  return Array.isArray(data) ? data : [];
}

async function fetchEvents(username) {
  const data = await fetchJson(
    `${API_URL}${encodeURIComponent(username)}/events/public?per_page=${ACTIVITY_FETCH}`,
    "Couldn't find activity for this user."
  );
  return Array.isArray(data) ? data : [];
}

// Everything Compare needs for ONE developer. The profile and the repositories
// are requested at the same time, not one after the other.
async function loadDeveloper(username) {
  const [user, repoList] = await Promise.all([
    fetchUser(username),
    fetchRepos(username),
  ]);

  return { user, repos: repoList, ...analyzeDeveloper(user, repoList) };
}

/* ---------- Messages ---------- */

function showMessage(element, text, options) {
  const settings = options || {};

  element.replaceChildren();

  if (settings.loading) {
    const spinner = document.createElement("span");
    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");
    element.append(spinner);
  }

  element.append(document.createTextNode(text));
  element.classList.toggle("is-error", Boolean(settings.isError));
  element.hidden = false;
}

function hideMessage(element) {
  element.hidden = true;
  element.replaceChildren();
  element.classList.remove("is-error");
}

/* ---------- Tabs ---------- */

function selectTab(selected, moveFocus) {
  TABS.forEach(({ tab, panel }) => {
    const active = tab === selected;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1; // only the active tab is in the Tab key order
    panel.hidden = !active;
  });

  if (moveFocus) selected.focus();

  // A chart drawn while its tab was hidden may have the wrong size, so refit it
  if (selected === tabSearch) {
    if (languageChart) languageChart.resize();
    if (starsChart) starsChart.resize();
  } else if (compareChart) {
    compareChart.resize();
  }
}

// Arrow keys move between tabs, as screen reader users expect
function handleTabKeydown(event) {
  const current = TABS.findIndex(({ tab }) => tab === event.target);
  if (current === -1) return;

  let next = -1;
  if (event.key === "ArrowRight") next = (current + 1) % TABS.length;
  else if (event.key === "ArrowLeft") next = (current - 1 + TABS.length) % TABS.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = TABS.length - 1;

  if (next === -1) return;

  event.preventDefault();
  selectTab(TABS[next].tab, true);
}

/* ---------- Profile ---------- */

function createStat(label, value) {
  const wrapper = document.createElement("div");
  wrapper.className = "stat";

  const term = document.createElement("dt");
  term.textContent = label;

  const description = document.createElement("dd");
  const number = Number(value);
  description.textContent = Number.isFinite(number) ? number.toLocaleString() : "—";

  wrapper.append(description, term);
  return wrapper;
}

function createMetaList(user) {
  const location = cleanText(user.location);
  const blogText = cleanText(user.blog);
  const blogUrl = getSafeUrl(user.blog);

  if (!location && !blogText) return null; // nothing to show, so no empty list

  const list = document.createElement("ul");
  list.className = "profile-meta";

  if (location) {
    const item = document.createElement("li");
    item.textContent = `Location: ${location}`;
    list.append(item);
  }

  if (blogText) {
    const item = document.createElement("li");
    item.append("Website: ");

    if (blogUrl) {
      const link = document.createElement("a");
      link.href = blogUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = blogText;
      item.append(link);
    } else {
      item.append(blogText); // not a usable link, so show it as plain text
    }
    list.append(item);
  }

  return list;
}

function createProfileCard(user) {
  const card = document.createElement("article");
  card.className = "card profile-card";

  const login = cleanText(user.login);

  const avatar = document.createElement("img");
  avatar.className = "profile-avatar";
  avatar.src = user.avatar_url;
  avatar.alt = `Avatar of ${login}`;
  avatar.width = 120;
  avatar.height = 120;
  avatar.addEventListener("error", () => avatar.classList.add("is-broken"));

  const name = document.createElement("h3");
  name.className = "card-title";
  name.textContent = cleanText(user.name) || login;

  const loginLink = document.createElement("a");
  loginLink.className = "profile-login";
  loginLink.href = getSafeUrl(user.html_url) || `https://github.com/${encodeURIComponent(login)}`;
  loginLink.target = "_blank";
  loginLink.rel = "noopener noreferrer";
  loginLink.textContent = `@${login}`;

  const bio = document.createElement("p");
  bio.className = "card-text";
  bio.textContent = cleanText(user.bio) || "This user hasn't added a bio.";

  card.append(avatar, name, loginLink, bio);

  const meta = createMetaList(user);
  if (meta) card.append(meta);

  const stats = document.createElement("dl");
  stats.className = "profile-stats";
  stats.append(
    createStat("Followers", user.followers),
    createStat("Following", user.following),
    createStat("Public repos", user.public_repos)
  );
  card.append(stats);

  return card;
}

function renderUser(user) {
  hideMessage(message);
  grid.replaceChildren(createProfileCard(user));
}

/* ---------- Developer insights ---------- */

// Whole months between the account's creation date and now (calendar math)
function getAccountAge(createdAt) {
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return null;

  const now = new Date();
  let months =
    (now.getFullYear() - created.getFullYear()) * 12 +
    (now.getMonth() - created.getMonth());

  // If this month's day hasn't arrived yet, the last month isn't complete
  if (now.getDate() < created.getDate()) months -= 1;

  return { months: Math.max(0, months) };
}

function formatAccountAge(age) {
  if (!age) return "—";
  if (age.months < 1) return "Under 1 month";
  if (age.months < 12) {
    return `${age.months} ${pluralize(age.months, "month", "months")}`;
  }

  // toFixed() returns a string, so wrap it in Number() to drop a trailing ".0"
  const years = Number((age.months / 12).toFixed(1));
  return `${years.toLocaleString()} ${pluralize(years, "year", "years")}`;
}

function formatAverage(value) {
  return Number(value.toFixed(1)).toLocaleString();
}

// Repos pushed to within the last `days` days. Date.parse(null) is NaN, and
// NaN >= anything is false, so repos with no push date are simply not counted.
function countRecentRepos(list, days) {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return list.filter((repo) => Date.parse(repo.pushed_at) >= cutoff).length;
}

function getInsights(user, list, publicRepoCount) {
  // Adds up one numeric field across all repos, ignoring missing values
  const sum = (key) =>
    list.reduce((total, repo) => total + (Number(repo[key]) || 0), 0);

  const totalStars = sum("stargazers_count");
  const totalForks = sum("forks_count");
  const { stats } = getLanguageStats(list);

  return {
    totalStars,
    totalForks,
    averageStars: list.length ? totalStars / list.length : 0,
    topLanguage: stats[0] || null,
    age: getAccountAge(user.created_at),
    // The numbers the score formula uses
    scoreInputs: {
      repos: publicRepoCount,
      stars: totalStars,
      followers: Number(user.followers) || 0,
      activity: countRecentRepos(list, ACTIVITY_DAYS),
    },
  };
}

// points = min(value / cap, 1) x 25. Dividing by the cap gives 0 to 1,
// min() stops it at 1, and multiplying scales it to the part's 25 points.
function calculateScore(inputs) {
  const parts = SCORE_PARTS.map((part) => {
    const value = Math.max(0, Number(inputs[part.key]) || 0);
    const points = Math.min(value / part.cap, 1) * POINTS_PER_PART;
    return { ...part, value, points };
  });

  const score = Math.round(parts.reduce((total, part) => total + part.points, 0));
  return { score, parts };
}

// The one place that turns a profile and its repos into numbers.
// Search and Compare both call this, so they can never disagree.
function analyzeDeveloper(user, repoList) {
  const totalRepos = Number(user.public_repos) || repoList.length;
  const insights = getInsights(user, repoList, totalRepos);
  const { score, parts } = calculateScore(insights.scoreInputs);
  return { totalRepos, insights, score, parts };
}

function getTier(score) {
  const tier = SCORE_TIERS.find((item) => score >= item.min);
  return tier ? tier.label : "";
}

function createInsightCard(label, value, hint, isText) {
  const card = document.createElement("div");
  card.className = "insight-card";

  const term = document.createElement("dt");
  term.textContent = label;

  const description = document.createElement("dd");
  description.className = isText ? "insight-value is-text" : "insight-value";
  description.textContent = value;

  card.append(term, description);

  if (hint) {
    const note = document.createElement("dd");
    note.className = "insight-hint";
    note.textContent = hint;
    card.append(note);
  }

  return card;
}

function createScorePartItem(part) {
  const item = document.createElement("li");

  const text = document.createElement("span");
  text.className = "score-part-text";

  const name = document.createElement("strong");
  name.textContent = part.label;

  const detail = document.createElement("span");
  detail.className = "score-part-detail";
  detail.textContent = `${formatNumber(part.value)} ${part.unit} (cap ${part.cap})`;

  text.append(name, detail);

  const points = document.createElement("span");
  points.className = "score-points";
  points.textContent = `${Number(part.points.toFixed(1))} pts`;

  item.append(text, points);
  return item;
}

function setScorePanel(open) {
  scorePanel.hidden = !open;
  scoreInfoButton.setAttribute("aria-expanded", String(open));
}

function renderInsights() {
  if (!profile) return;

  const { insights, score, parts } = analyzeDeveloper(profile, repos);

  scoreValue.textContent = score;
  scoreTier.textContent = getTier(score);
  scoreBarFill.style.width = `${score}%`;
  scoreParts.replaceChildren(...parts.map(createScorePartItem));

  const topLanguage = insights.topLanguage;
  const joined = formatDate(profile.created_at);

  insightGrid.replaceChildren(
    createInsightCard("Total stars", formatNumber(insights.totalStars)),
    createInsightCard("Total forks", formatNumber(insights.totalForks)),
    createInsightCard(
      "Most used language",
      topLanguage ? topLanguage.language : "—",
      topLanguage
        ? `${topLanguage.count} ${pluralize(topLanguage.count, "repo", "repos")}`
        : "",
      true
    ),
    createInsightCard(
      "Account age",
      formatAccountAge(insights.age),
      joined ? `Joined ${joined}` : ""
    ),
    createInsightCard("Average stars per repo", formatAverage(insights.averageStars))
  );

  // GitHub returns at most 100 repos per request, so be upfront about it
  if (totalPublicRepos > repos.length) {
    insightsNote.textContent = `Stars, forks and languages come from the ${repos.length} most recently updated repositories (of ${totalPublicRepos.toLocaleString()}). The repository count in the score uses the full total.`;
    insightsNote.hidden = false;
  } else {
    insightsNote.hidden = true;
    insightsNote.textContent = "";
  }

  insightsSection.hidden = false;
}

function clearInsights() {
  insightsSection.hidden = true;
  insightGrid.replaceChildren();
  scoreParts.replaceChildren();
  insightsNote.hidden = true;
  insightsNote.textContent = "";
  setScorePanel(false);
}

function handleScoreInfoClick() {
  setScorePanel(scorePanel.hidden); // open if closed, close if open
}

// Esc closes the explanation and returns focus to its button
function handleScoreInfoKeydown(event) {
  if (event.key === "Escape" && !scorePanel.hidden) {
    setScorePanel(false);
    scoreInfoButton.focus();
  }
}

/* ---------- Language statistics ---------- */

// Step 1: count repos per language, e.g. { JavaScript: 5, CSS: 2 }
// Repos with a null language are skipped.
function countLanguages(list) {
  return list.reduce((counts, repo) => {
    const language = cleanText(repo.language);
    if (!language) return counts;

    counts[language] = (counts[language] || 0) + 1;
    return counts;
  }, {});
}

// Step 2: turn the counts into sorted entries with percentages
function getLanguageStats(list) {
  const counts = countLanguages(list);
  const entries = Object.entries(counts); // [["JavaScript", 5], ["CSS", 2]]
  const total = entries.reduce((sum, [, count]) => sum + count, 0);

  const stats = entries
    .map(([language, count]) => ({
      language,
      count,
      percent: (count / total) * 100,
    }))
    // Most repos first. If tied, sort A to Z so the order never jumps around.
    .sort((a, b) => b.count - a.count || a.language.localeCompare(b.language));

  return { stats, total };
}

function formatPercent(percent) {
  return percent < 1 ? "<1%" : `${Math.round(percent)}%`;
}

function createLanguageItem(stat) {
  const item = document.createElement("li");
  item.className = "language-item";

  const row = document.createElement("div");
  row.className = "language-row";

  const name = document.createElement("span");
  name.className = "language-name";
  name.textContent = stat.language;

  const value = document.createElement("span");
  value.className = "language-value";
  value.textContent = `${formatPercent(stat.percent)} · ${stat.count} ${pluralize(
    stat.count,
    "repo",
    "repos"
  )}`;

  row.append(name, value);

  // Decorative bar: the text above already says everything a screen reader needs
  const track = document.createElement("div");
  track.className = "language-bar";
  track.setAttribute("aria-hidden", "true");

  const fill = document.createElement("span");
  fill.className = "language-bar-fill";
  fill.style.width = `${Math.min(100, stat.percent)}%`;

  track.append(fill);
  item.append(row, track);
  return item;
}

function renderLanguages() {
  const { stats, total } = getLanguageStats(repos);

  languagesSection.hidden = false;

  if (total === 0) {
    languageList.replaceChildren();
    languageNote.textContent = "No language data is available for these repositories.";
    return;
  }

  const top = stats.slice(0, TOP_LANGUAGES);
  languageList.replaceChildren(...top.map(createLanguageItem));

  let note = `Based on ${total} of ${repos.length} ${pluralize(
    repos.length,
    "repository",
    "repositories"
  )} with a detected language.`;

  const hidden = stats.length - top.length;
  if (hidden > 0) {
    note += ` ${hidden} other ${pluralize(hidden, "language is", "languages are")} not shown.`;
  }
  languageNote.textContent = note;
}

function clearLanguages() {
  languagesSection.hidden = true;
  languageList.replaceChildren();
  languageNote.textContent = "";
}

/* ---------- Charts (Chart.js) ---------- */

// If the CDN is blocked or offline, Chart doesn't exist. Check before using it.
function chartsAvailable() {
  return typeof Chart !== "undefined";
}

// Runs once: colors and fonts that match the page
function setChartDefaults() {
  if (chartDefaultsSet) return;
  chartDefaultsSet = true;

  Chart.defaults.color = "#9aa5b1";
  Chart.defaults.borderColor = "#2a313c";
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    Chart.defaults.animation = false;
  }
}

// Destroys one chart and returns null, so callers can write:
//   languageChart = destroyChart(languageChart, languageCanvas);
// Without this, Chart.js keeps drawing on the same canvas and you get
// "Canvas is already in use" errors and ghost charts.
function destroyChart(chart, canvas) {
  if (chart) chart.destroy();

  // Safety net: destroy anything still attached to this canvas
  if (chartsAvailable()) {
    const leftover = Chart.getChart(canvas);
    if (leftover) leftover.destroy();
  }
  return null;
}

function destroyCharts() {
  languageChart = destroyChart(languageChart, languageCanvas);
  starsChart = destroyChart(starsChart, starsCanvas);
}

function createLanguageChart() {
  const { stats, total } = getLanguageStats(repos);

  languageCard.hidden = total === 0;
  if (total === 0) return;

  const top = stats.slice(0, TOP_LANGUAGES);
  const otherCount = stats
    .slice(TOP_LANGUAGES)
    .reduce((sum, stat) => sum + stat.count, 0);

  const labels = top.map((stat) => stat.language);
  const data = top.map((stat) => stat.count);
  const colors = top.map((stat, index) => CHART_COLORS[index]);

  // Group everything after the top 5 into one "Other" slice
  if (otherCount > 0) {
    labels.push("Other");
    data.push(otherCount);
    colors.push(OTHER_COLOR);
  }

  languageCanvas.setAttribute(
    "aria-label",
    `Doughnut chart of languages by repository count: ${labels
      .map((label, index) => `${label} ${data[index]}`)
      .join(", ")}.`
  );

  languageChart = new Chart(languageCanvas, {
    type: "doughnut",
    data: {
      labels,
      datasets: [
        {
          data,
          backgroundColor: colors,
          borderColor: "#161b22",
          borderWidth: 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "62%",
      plugins: {
        legend: {
          position: "bottom",
          labels: { boxWidth: 12, padding: 14 },
        },
        tooltip: {
          callbacks: {
            label: (context) => {
              const count = context.parsed;
              const percent = Math.round((count / total) * 100);
              return ` ${context.label}: ${count} ${pluralize(count, "repo", "repos")} (${percent}%)`;
            },
          },
        },
      },
    },
  });
}

function createStarsChart() {
  const top = sortRepos(repos, "stars")
    .filter((repo) => (repo.stargazers_count || 0) > 0)
    .slice(0, TOP_STARRED);

  // No starred repos: show a message instead of an empty chart
  starsWrap.hidden = top.length === 0;
  starsEmpty.hidden = top.length > 0;
  if (top.length === 0) return;

  const labels = top.map((repo) => cleanText(repo.name));
  const data = top.map((repo) => repo.stargazers_count);

  starsCanvas.setAttribute(
    "aria-label",
    `Bar chart of top repositories by stars: ${labels
      .map((label, index) => `${label} ${data[index]}`)
      .join(", ")}.`
  );

  starsChart = new Chart(starsCanvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Stars",
          data,
          backgroundColor: CHART_COLORS[0],
          borderRadius: 4,
        },
      ],
    },
    options: {
      indexAxis: "y", // horizontal bars, so long repo names stay readable
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (context) =>
              ` ${context.parsed.x.toLocaleString()} ${pluralize(context.parsed.x, "star", "stars")}`,
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          ticks: { precision: 0 }, // whole numbers only: you can't have half a star
        },
        y: {
          grid: { display: false },
          ticks: {
            // Shorten very long repo names so they don't squash the bars
            callback(value) {
              const label = this.getLabelForValue(value);
              return label.length > 18 ? `${label.slice(0, 17)}…` : label;
            },
          },
        },
      },
    },
  });
}

function renderCharts() {
  destroyCharts(); // always clear the old charts first

  chartsSection.hidden = false;

  if (!chartsAvailable()) {
    languageCard.hidden = true;
    starsCard.hidden = true;
    chartNote.textContent = "Charts couldn't load. Check your internet connection and refresh the page.";
    chartNote.hidden = false;
    return;
  }

  chartNote.hidden = true;
  starsCard.hidden = false;

  setChartDefaults();
  createLanguageChart();
  createStarsChart();
}

function clearCharts() {
  destroyCharts();
  chartsSection.hidden = true;
  chartNote.hidden = true;
  chartNote.textContent = "";
}

/* ---------- Recent activity ---------- */

// "owner/repo" -> a safe GitHub link, or null if the name looks wrong
function repoUrl(fullName) {
  const parts = cleanText(fullName).split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return `https://github.com/${parts.map(encodeURIComponent).join("/")}`;
}

// "refs/heads/main" -> "main"
function shortRef(ref) {
  return cleanText(ref).replace(/^refs\/(heads|tags)\//, "");
}

// Commit count for a push. Some events don't include one, so this can be 0.
function pushCommitCount(payload) {
  const size = Number(payload.size);
  if (Number.isFinite(size) && size > 0) return size;
  return Array.isArray(payload.commits) ? payload.commits.length : 0;
}

const ACTION_WORDS = { opened: "Opened", closed: "Closed", reopened: "Reopened" };

// Every event type has a different payload shape. This turns each one into
// { icon, before, after }, which reads: "<before> <repo link><after>"
function describeEvent(event) {
  const payload = event.payload || {};
  const action = cleanText(payload.action);

  switch (event.type) {
    case "PushEvent": {
      const count = pushCommitCount(payload);
      const branch = shortRef(payload.ref);
      return {
        icon: "↑",
        before: count
          ? `Pushed ${count} ${pluralize(count, "commit", "commits")} to`
          : "Pushed to",
        after: branch ? ` (${branch})` : "",
      };
    }

    case "WatchEvent":
      return { icon: "★", before: "Starred" };

    case "PullRequestEvent": {
      const pr = payload.pull_request || {};
      const number = payload.number || pr.number;
      const merged = action === "closed" && pr.merged === true;
      const verb = merged ? "Merged" : ACTION_WORDS[action] || "Updated";
      const what = number ? `pull request #${number}` : "a pull request";
      return { icon: "⇄", before: `${verb} ${what} in` };
    }

    case "PullRequestReviewEvent":
      return { icon: "⇄", before: "Reviewed a pull request in" };

    case "PullRequestReviewCommentEvent":
      return { icon: "⇄", before: "Commented on a pull request in" };

    case "IssuesEvent": {
      const number = payload.issue && payload.issue.number;
      const verb = ACTION_WORDS[action] || "Updated";
      return { icon: "!", before: number ? `${verb} issue #${number} in` : `${verb} an issue in` };
    }

    case "IssueCommentEvent": {
      const number = payload.issue && payload.issue.number;
      return { icon: "!", before: number ? `Commented on #${number} in` : "Commented in" };
    }

    case "CommitCommentEvent":
      return { icon: "!", before: "Commented on a commit in" };

    case "CreateEvent": {
      const type = cleanText(payload.ref_type);
      const ref = shortRef(payload.ref);
      if (type === "repository") return { icon: "+", before: "Created repository" };
      if (type && ref) return { icon: "+", before: `Created ${type} ${ref} in` };
      return { icon: "+", before: "Created something in" };
    }

    case "DeleteEvent": {
      const type = cleanText(payload.ref_type) || "item";
      const ref = shortRef(payload.ref);
      return { icon: "−", before: ref ? `Deleted ${type} ${ref} from` : `Deleted a ${type} from` };
    }

    case "ForkEvent":
      return { icon: "⑂", before: "Forked" };

    case "ReleaseEvent": {
      const tag = payload.release && cleanText(payload.release.tag_name);
      return { icon: "▲", before: tag ? `Released ${tag} in` : "Published a release in" };
    }

    case "PublicEvent":
      return { icon: "◎", before: "Made", after: " public" };

    case "MemberEvent":
      return { icon: "+", before: "Was added to" };

    default:
      return { icon: "•", before: "Was active in" };
  }
}

function createTimelineItem(event) {
  const info = describeEvent(event);

  const item = document.createElement("li");
  item.className = "timeline-item";

  const icon = document.createElement("span");
  icon.className = "timeline-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = info.icon;

  const body = document.createElement("div");
  body.className = "timeline-body";

  const text = document.createElement("p");
  text.className = "timeline-text";
  text.append(`${info.before} `);

  const repoName = cleanText(event.repo && event.repo.name);
  const url = repoUrl(repoName);
  if (url) {
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = repoName;
    text.append(link);
  } else {
    text.append(repoName || "a repository");
  }

  if (info.after) text.append(info.after);

  const time = document.createElement("time");
  time.className = "timeline-time";
  time.dateTime = event.created_at;
  time.textContent = timeAgo(event.created_at);
  time.title = new Date(event.created_at).toLocaleString(); // full date on hover

  body.append(text, time);
  item.append(icon, body);
  return item;
}

function renderActivity(events) {
  // Skip anything without a type or a readable date, then keep the newest 10
  const usable = events
    .filter(
      (event) =>
        event &&
        typeof event.type === "string" &&
        Number.isFinite(Date.parse(event.created_at))
    )
    .slice(0, ACTIVITY_COUNT);

  activitySection.hidden = false;

  if (usable.length === 0) {
    timeline.hidden = true;
    timeline.replaceChildren();
    activityNote.hidden = true;
    showMessage(activityMessage, "No public activity in the last 90 days.");
    return;
  }

  hideMessage(activityMessage);
  timeline.replaceChildren(...usable.map(createTimelineItem));
  timeline.hidden = false;

  activityNote.textContent = `Showing the ${usable.length} most recent public ${pluralize(
    usable.length,
    "event",
    "events"
  )}. GitHub only keeps about 90 days of activity.`;
  activityNote.hidden = false;
}

function clearActivity() {
  activitySection.hidden = true;
  hideMessage(activityMessage);
  timeline.hidden = true;
  timeline.replaceChildren();
  activityNote.hidden = true;
  activityNote.textContent = "";
}

async function loadActivity(username, requestId) {
  activitySection.hidden = false;
  showMessage(activityMessage, "Loading recent activity…", { loading: true });

  try {
    const events = await fetchEvents(username);
    if (requestId !== latestRequest) return; // a newer search replaced this one

    console.log(events);
    renderActivity(events);
  } catch (error) {
    if (requestId !== latestRequest) return;

    console.error(error);
    timeline.hidden = true;
    timeline.replaceChildren();
    activityNote.hidden = true;
    showMessage(
      activityMessage,
      error instanceof AppError ? error.message : "Couldn't load recent activity. Please try again.",
      { isError: true }
    );
  }
}

/* ---------- Contribution graph (image) ---------- */

function renderGraph(login) {
  graphSection.hidden = false;
  graphFrame.hidden = false;
  graphNote.textContent = "Loading contribution graph…";
  graphImage.alt = `Contribution graph for ${login}`;
  graphImage.src = `${GRAPH_URL}${GRAPH_COLOR}/${encodeURIComponent(login)}`;
}

function clearGraph() {
  graphSection.hidden = true;
  graphImage.removeAttribute("src"); // setting src="" can trigger a false error
  graphImage.alt = "";
  graphNote.textContent = "";
}

graphImage.addEventListener("load", () => {
  if (graphSection.hidden) return;
  graphNote.textContent = GRAPH_NOTE;
});

graphImage.addEventListener("error", () => {
  if (graphSection.hidden) return;
  graphFrame.hidden = true;
  graphNote.textContent =
    "Couldn't load the contribution graph. The free service it comes from may be down.";
});

/* ---------- Repositories ---------- */

// Returns a sorted COPY. sort() changes the array it's called on, so never sort the original.
function sortRepos(list, mode) {
  const time = (repo) => Date.parse(repo.updated_at) || 0;
  const byRecent = (a, b) => time(b) - time(a);

  const copy = [...list];

  if (mode === "recent") return copy.sort(byRecent);

  // Most stars first. If stars tie, the more recently updated repo wins.
  return copy.sort(
    (a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0) || byRecent(a, b)
  );
}

function createRepoStat(symbol, value, label) {
  const item = document.createElement("li");

  const icon = document.createElement("span");
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = symbol;

  const hiddenLabel = document.createElement("span");
  hiddenLabel.className = "visually-hidden";
  hiddenLabel.textContent = `${label}: `;

  item.append(icon, hiddenLabel, formatNumber(value));
  return item;
}

function createRepoCard(repo) {
  const card = document.createElement("article");
  card.className = "card repo-card";

  const name = document.createElement("h3");
  name.className = "card-title";
  name.textContent = cleanText(repo.name);

  const description = document.createElement("p");
  description.className = "card-text";
  description.textContent = cleanText(repo.description) || "No description provided.";

  const stats = document.createElement("ul");
  stats.className = "repo-stats";

  const language = cleanText(repo.language);
  if (language) {
    const item = document.createElement("li");
    item.className = "repo-language";
    item.textContent = language;
    stats.append(item);
  }

  stats.append(
    createRepoStat("★", repo.stargazers_count, "Stars"),
    createRepoStat("⑂", repo.forks_count, "Forks")
  );

  card.append(name, description, stats);

  const updated = formatDate(repo.updated_at);
  if (updated) {
    const date = document.createElement("p");
    date.className = "repo-updated";
    date.textContent = `Updated ${updated}`;
    card.append(date);
  }

  const url = getSafeUrl(repo.html_url);
  if (url) {
    const link = document.createElement("a");
    link.className = "repo-link";
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open on GitHub";
    link.setAttribute("aria-label", `Open ${cleanText(repo.name)} on GitHub`);
    card.append(link);
  }

  return card;
}

// Rebuilds the repo list from the `repos` array, the sort mode and the visible count
function renderRepos() {
  const sorted = sortRepos(repos, sortMode);
  const visible = sorted.slice(0, visibleCount);
  const remaining = sorted.length - visible.length;

  repoGrid.replaceChildren(...visible.map(createRepoCard));

  let note = `Showing ${visible.length} of ${sorted.length} ${pluralize(
    sorted.length,
    "repository",
    "repositories"
  )}.`;
  if (totalPublicRepos > sorted.length) {
    note += ` This profile has ${totalPublicRepos.toLocaleString()} public repositories, but GitHub returns at most ${MAX_REPOS} here.`;
  }
  repoNote.textContent = note;
  repoNote.hidden = false;

  showMoreButton.hidden = remaining <= 0;
  showMoreButton.textContent = `Show ${Math.min(PAGE_SIZE, remaining)} more`;
}

function clearRepos() {
  profile = null;
  repos = [];
  totalPublicRepos = 0;
  visibleCount = PAGE_SIZE;

  clearInsights();
  clearLanguages();
  clearCharts();

  reposSection.hidden = true;
  hideMessage(reposMessage);
  repoGrid.replaceChildren();
  repoNote.hidden = true;
  showMoreButton.hidden = true;
  sortField.hidden = false;
}

async function loadRepos(username, user, requestId) {
  clearRepos();
  profile = user; // set after clearRepos(), which resets it
  reposSection.hidden = false;
  showMessage(reposMessage, "Loading repositories…", { loading: true });

  try {
    const data = await fetchRepos(username);
    if (requestId !== latestRequest) return; // a newer search replaced this one

    console.log(data);
    repos = data;
    totalPublicRepos = Number(user.public_repos) || data.length;
    visibleCount = PAGE_SIZE;

    if (repos.length === 0) {
      sortField.hidden = true;
      showMessage(reposMessage, "This user has no public repositories yet.");
      renderInsights(); // followers and account age still count
      return;
    }

    hideMessage(reposMessage);
    renderInsights();
    renderLanguages();
    renderCharts();
    renderRepos();
  } catch (error) {
    if (requestId !== latestRequest) return;

    console.error(error);
    sortField.hidden = true;
    showMessage(
      reposMessage,
      error instanceof AppError ? error.message : "Couldn't load repositories. Please try again.",
      { isError: true }
    );
  }
}

function handleSortChange() {
  sortMode = sortSelect.value;
  visibleCount = PAGE_SIZE; // start from the top of the new order
  renderRepos();
}

function handleShowMore() {
  const previousCount = visibleCount;
  visibleCount += PAGE_SIZE;
  renderRepos();

  // Keep keyboard focus useful: jump to the first newly added card's link
  const firstNew = repoGrid.children[previousCount];
  const link = firstNew && firstNew.querySelector("a");
  if (link) link.focus();
}

/* ---------- Compare mode ---------- */

// 0 if the first number is higher, 1 if the second is, -1 for a tie
function getWinner(first, second) {
  if (first > second) return 0;
  if (second > first) return 1;
  return -1;
}

// "octocat leads in 3 of 4 categories; torvalds leads in 1."
function describeResult(names, wins) {
  const total = COMPARE_METRICS.length;
  const [first, second] = wins;

  if (first === 0 && second === 0) return "These two are tied in every category.";

  if (first === second) {
    return `It's a draw: ${names[0]} and ${names[1]} each lead in ${first} ${pluralize(
      first,
      "category",
      "categories"
    )}.`;
  }

  const leader = first > second ? 0 : 1;
  const other = 1 - leader;

  let text = `${names[leader]} leads in ${wins[leader]} of ${total} categories`;
  text += wins[other] > 0 ? `; ${names[other]} leads in ${wins[other]}.` : ".";
  return text;
}

function createCompareProfile(dev, color) {
  const login = cleanText(dev.user.login);

  const card = document.createElement("article");
  card.className = "compare-profile";
  card.style.setProperty("--swatch", color); // the colored top border and avatar ring

  const avatar = document.createElement("img");
  avatar.className = "compare-avatar";
  avatar.src = dev.user.avatar_url;
  avatar.alt = `Avatar of ${login}`;
  avatar.width = 56;
  avatar.height = 56;

  const name = document.createElement("p");
  name.className = "compare-profile-name";
  name.textContent = cleanText(dev.user.name) || login;

  const link = document.createElement("a");
  link.className = "compare-profile-login";
  link.href = getSafeUrl(dev.user.html_url) || `https://github.com/${encodeURIComponent(login)}`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = `@${login}`;

  card.append(avatar, name, link);
  return card;
}

function createCompareHeader(logins) {
  const row = document.createElement("tr");

  const corner = document.createElement("th");
  corner.scope = "col";
  corner.textContent = "Category";
  row.append(corner);

  logins.forEach((login, index) => {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.className = "compare-head-user";
    cell.style.setProperty("--swatch", COMPARE_STYLES[index].line);
    cell.textContent = `@${login}`;
    row.append(cell);
  });

  return row;
}

// One table cell. The winner gets a highlight AND the word "Leads", so the
// result never depends on color alone.
function createCompareCell(text, isWinner) {
  const cell = document.createElement("td");
  cell.className = isWinner ? "compare-cell is-winner" : "compare-cell";

  const value = document.createElement("span");
  value.className = "compare-value";
  value.textContent = text;
  cell.append(value);

  if (isWinner) {
    const badge = document.createElement("span");
    badge.className = "winner-badge";
    badge.textContent = "Leads";
    cell.append(badge);
  }

  return cell;
}

function createCompareRow(label, texts, winnerIndex) {
  const row = document.createElement("tr");

  const heading = document.createElement("th");
  heading.scope = "row";
  heading.textContent = label;

  row.append(
    heading,
    createCompareCell(texts[0], winnerIndex === 0),
    createCompareCell(texts[1], winnerIndex === 1)
  );
  return row;
}

function destroyCompareChart() {
  compareChart = destroyChart(compareChart, compareCanvas);
}

// Radar chart of the four score parts. Raw numbers can't share one axis
// (10,000 followers vs 30 repos), but points out of 25 can.
function renderCompareChart(devs, logins) {
  destroyCompareChart(); // always clear the old chart first

  if (!chartsAvailable()) {
    compareChartCard.hidden = true;
    compareChartNote.textContent =
      "The chart couldn't load. Check your internet connection and refresh the page.";
    compareChartNote.hidden = false;
    return;
  }

  compareChartNote.hidden = true;
  compareChartCard.hidden = false;
  setChartDefaults();

  const labels = SCORE_PARTS.map((part) => part.label);
  const points = devs.map((dev) => dev.parts.map((part) => Number(part.points.toFixed(1))));

  compareCanvas.setAttribute(
    "aria-label",
    `Radar chart comparing ${logins[0]} and ${logins[1]} on score points out of ${POINTS_PER_PART}: ${labels
      .map((label, index) => `${label} ${points[0][index]} versus ${points[1][index]}`)
      .join(", ")}.`
  );

  compareChart = new Chart(compareCanvas, {
    type: "radar",
    data: {
      labels,
      datasets: devs.map((dev, index) => ({
        label: logins[index],
        data: points[index],
        borderColor: COMPARE_STYLES[index].line,
        backgroundColor: COMPARE_STYLES[index].fill,
        pointBackgroundColor: COMPARE_STYLES[index].line,
        borderWidth: 2,
        pointRadius: 3,
        fill: true,
      })),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        r: {
          min: 0,
          max: POINTS_PER_PART,
          ticks: { stepSize: 5, showLabelBackdrop: false },
          grid: { color: "#2a313c" },
          angleLines: { color: "#2a313c" },
          pointLabels: { color: "#e6edf3", font: { size: 13 } },
        },
      },
      plugins: {
        legend: {
          position: "bottom",
          labels: { boxWidth: 12, padding: 14 },
        },
        tooltip: {
          callbacks: {
            label: (context) =>
              ` ${context.dataset.label}: ${context.parsed.r} / ${POINTS_PER_PART} pts`,
          },
        },
      },
    },
  });
}

function renderCompare(devs) {
  const logins = devs.map((dev) => cleanText(dev.user.login));

  hideMessage(compareMessage);
  compareResults.hidden = false;

  compareProfiles.replaceChildren(
    ...devs.map((dev, index) => createCompareProfile(dev, COMPARE_STYLES[index].line))
  );

  compareHead.replaceChildren(createCompareHeader(logins));

  // One row per metric, counting who wins each
  const wins = [0, 0];
  const rows = COMPARE_METRICS.map((metric) => {
    const values = devs.map((dev) => metric.getValue(dev));
    const winner = getWinner(values[0], values[1]);
    if (winner !== -1) wins[winner] += 1;

    return createCompareRow(
      metric.label,
      values.map((value) => metric.format(value)),
      winner
    );
  });

  // Top language has no winner: "more" isn't "better", so it's shown, not ranked
  const languageTexts = devs.map((dev) => {
    const top = dev.insights.topLanguage;
    return top
      ? `${top.language} (${top.count} ${pluralize(top.count, "repo", "repos")})`
      : "—";
  });
  rows.push(createCompareRow("Top language", languageTexts, -1));

  compareBody.replaceChildren(...rows);
  compareSummary.textContent = describeResult(logins, wins);

  // GitHub returns at most 100 repos per request, so be upfront about it
  const capped = devs
    .map((dev, index) => ({ dev, login: logins[index] }))
    .filter(({ dev }) => dev.totalRepos > dev.repos.length);

  if (capped.length > 0) {
    const who = capped.map(({ login }) => `@${login}`).join(" and ");
    compareNote.textContent = `Total stars and top language for ${who} come from the ${MAX_REPOS} most recently updated repositories, because GitHub returns at most ${MAX_REPOS} at a time.`;
    compareNote.hidden = false;
  } else {
    compareNote.hidden = true;
    compareNote.textContent = "";
  }

  renderCompareChart(devs, logins);
}

function clearCompare() {
  compareResults.hidden = true;
  compareProfiles.replaceChildren();
  compareHead.replaceChildren();
  compareBody.replaceChildren();
  compareSummary.textContent = "";
  compareNote.hidden = true;
  compareNote.textContent = "";
  compareChartNote.hidden = true;
  compareChartNote.textContent = "";
  destroyCompareChart();
}

async function handleCompareSubmit(event) {
  event.preventDefault(); // stop the page from reloading

  const names = compareInputs.map((field) => cleanUsername(field.value));
  compareInputs.forEach((field, index) => {
    field.value = names[index]; // show the cleaned-up version
  });

  clearCompare();

  // Check each name before any request is sent
  const emptyMessages = ["Type the first username.", "Type the second username."];
  for (let index = 0; index < names.length; index += 1) {
    const problem = validateUsername(names[index], emptyMessages[index]);
    if (problem) {
      showMessage(compareMessage, problem, { isError: true });
      compareInputs[index].focus();
      return;
    }
  }

  if (names[0].toLowerCase() === names[1].toLowerCase()) {
    showMessage(compareMessage, "Enter two different usernames to compare.", { isError: true });
    compareInputs[1].focus();
    return;
  }

  const requestId = ++latestCompare;

  showMessage(compareMessage, `Comparing ${names[0]} and ${names[1]}…`, { loading: true });
  compareButton.disabled = true;

  try {
    // Both developers load at the same time. Promise.all waits for BOTH, and
    // rejects as soon as EITHER fails, so one bad username shows one clear error.
    const developers = await Promise.all(names.map((name) => loadDeveloper(name)));
    if (requestId !== latestCompare) return; // a newer comparison replaced this one

    console.log(developers);
    renderCompare(developers);
  } catch (error) {
    if (requestId !== latestCompare) return;

    console.error(error);
    showMessage(
      compareMessage,
      error instanceof AppError ? error.message : "Something went wrong. Please try again.",
      { isError: true }
    );
  } finally {
    if (requestId === latestCompare) compareButton.disabled = false;
  }
}

/* ---------- Search ---------- */

async function handleSubmit(event) {
  event.preventDefault(); // stop the page from reloading

  const username = cleanUsername(input.value);
  input.value = username; // show the cleaned-up version

  clearRepos();
  clearActivity();
  clearGraph();

  const problem = validateUsername(username, "Type a GitHub username to search.");
  if (problem) {
    grid.replaceChildren();
    showMessage(message, problem, { isError: true });
    input.focus();
    return;
  }

  const requestId = ++latestRequest;

  grid.replaceChildren();
  showMessage(message, `Loading ${username}…`, { loading: true });
  searchButton.disabled = true;

  try {
    const user = await fetchUser(username);
    if (requestId !== latestRequest) return; // a newer search replaced this one

    console.log(user);
    renderUser(user);
    renderGraph(cleanText(user.login) || username);

    // Not awaited on purpose: the profile is already on screen, and these
    // sections fill in below it. Each one handles its own errors.
    loadRepos(username, user, requestId);
    loadActivity(username, requestId);
  } catch (error) {
    if (requestId !== latestRequest) return;

    console.error(error);

    grid.replaceChildren();
    showMessage(
      message,
      error instanceof AppError ? error.message : "Something went wrong. Please try again.",
      { isError: true }
    );
  } finally {
    if (requestId === latestRequest) searchButton.disabled = false;
  }
}

// One listener covers both clicking "Search" and pressing Enter
form.addEventListener("submit", handleSubmit);
sortSelect.addEventListener("change", handleSortChange);
showMoreButton.addEventListener("click", handleShowMore);
scoreInfoButton.addEventListener("click", handleScoreInfoClick);
scoreInfo.addEventListener("keydown", handleScoreInfoKeydown);

compareForm.addEventListener("submit", handleCompareSubmit);

tabSearch.addEventListener("click", () => selectTab(tabSearch, false));
tabCompare.addEventListener("click", () => selectTab(tabCompare, false));
tabList.addEventListener("keydown", handleTabKeydown);

sortSelect.value = sortMode;