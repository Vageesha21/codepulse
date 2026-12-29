/* utils.js: constants and helpers that don't depend on the page layout. */

export const PAGE_SIZE = 6;     // repos shown at first, and added per "Show more" click
export const MAX_REPOS = 100;   // the most GitHub returns in one request
export const TOP_LANGUAGES = 5; // languages shown in the statistics
export const MAX_RECENT = 6;    // recent searches kept

// Developer Score: four parts, each worth up to 25 points (4 x 25 = 100).
// Each part grows in a straight line and stops growing at its cap.
export const POINTS_PER_PART = 25;
export const ACTIVITY_DAYS = 90;
export const SCORE_PARTS = [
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

// GitHub usernames: letters, numbers and single hyphens, up to 39 characters
export const USERNAME_PATTERN = /^[a-z\d](?:[a-z\d-]{0,38})$/i;

const RECENT_KEY = "codepulse:recent:v1";

/* ---------- Text helpers ---------- */

// Returns trimmed text, or "" for null, undefined and non-strings
export function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

// "  @octocat " -> "octocat"
export function cleanUsername(value) {
  return cleanText(value).replace(/^@/, "");
}

// Returns an error message for a bad username, or "" when it is fine
export function validateUsername(username, emptyMessage) {
  if (!username) return emptyMessage;
  if (!USERNAME_PATTERN.test(username)) {
    return "Enter a valid GitHub username (letters, numbers and hyphens only).";
  }
  return "";
}

// Returns a safe http(s) URL, or null. Blocks things like "javascript:..."
export function getSafeUrl(value) {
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

/* ---------- Formatting ---------- */

export function formatNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString() : "0";
}

export function formatDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function pluralize(count, singular, plural) {
  return count === 1 ? singular : plural;
}

export function formatPercent(percent) {
  return percent < 1 ? "<1%" : `${Math.round(percent)}%`;
}

export function formatAverage(value) {
  return Number(value.toFixed(1)).toLocaleString();
}

export function formatAccountAge(age) {
  if (!age) return "—";
  if (age.months < 1) return "Under 1 month";
  if (age.months < 12) {
    return `${age.months} ${pluralize(age.months, "month", "months")}`;
  }

  // toFixed() returns a string, so wrap it in Number() to drop a trailing ".0"
  const years = Number((age.months / 12).toFixed(1));
  return `${years.toLocaleString()} ${pluralize(years, "year", "years")}`;
}

// "2026-12-25T10:00:00Z" -> "2 days ago". Future dates (a wrong clock) say "just now".
export function timeAgo(isoString) {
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

/* ---------- Web storage (every call is wrapped in try/catch) ---------- */

// `type` is "localStorage" or "sessionStorage". Storage can be blocked
// (private mode, browser settings) or full, so none of these ever throw.
export function readJson(type, key, fallback = null) {
  try {
    const raw = window[type].getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (error) {
    return fallback;
  }
}

export function writeJson(type, key, value) {
  try {
    window[type].setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    return false;
  }
}

export function removeKey(type, key) {
  try {
    window[type].removeItem(key);
  } catch (error) {
    /* storage unavailable: nothing to remove */
  }
}

export function listKeys(type, prefix) {
  try {
    return Object.keys(window[type]).filter((key) => key.startsWith(prefix));
  } catch (error) {
    return [];
  }
}

/* ---------- Recent searches (localStorage) ---------- */

export function loadRecent() {
  const data = readJson("localStorage", RECENT_KEY, []);
  if (!Array.isArray(data)) return [];

  return data
    .filter((name) => typeof name === "string" && USERNAME_PATTERN.test(name))
    .slice(0, MAX_RECENT);
}

// Newest first, no duplicates (ignoring capital letters), at most MAX_RECENT
export function saveRecent(username) {
  const name = cleanText(username);
  if (!USERNAME_PATTERN.test(name)) return loadRecent();

  const others = loadRecent().filter((item) => item.toLowerCase() !== name.toLowerCase());
  const list = [name, ...others].slice(0, MAX_RECENT);

  writeJson("localStorage", RECENT_KEY, list);
  return list;
}

export function clearRecent() {
  removeKey("localStorage", RECENT_KEY);
}

/* ---------- Share links (URLSearchParams) ---------- */

// buildShareUrl({ user: "octocat" }) -> "https://site/index.html?user=octocat"
export function buildShareUrl(params) {
  const url = new URL(window.location.href);
  url.hash = "";
  url.search = new URLSearchParams(params).toString().replace(/%2C/gi, ","); // keep commas readable
  return url.toString();
}

// Reads ?user=octocat or ?compare=octocat,torvalds from the address bar
export function readShareParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    user: cleanUsername(params.get("user") || ""),
    compare: (params.get("compare") || "").split(",").map(cleanUsername).filter(Boolean),
  };
}

// Updates the address bar without reloading, so refreshing or copying it works
export function setUrlQuery(params) {
  try {
    window.history.replaceState(null, "", buildShareUrl(params));
  } catch (error) {
    /* some environments don't allow changing the URL */
  }
}

export function clearUrlQuery() {
  try {
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "";
    window.history.replaceState(null, "", url.toString());
  } catch (error) {
    /* some environments don't allow changing the URL */
  }
}

// Copies text to the clipboard. Returns true if it worked.
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (error) {
    /* fall through to the older method */
  }

  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();

  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch (error) {
    copied = false;
  }
  area.remove();
  return copied;
}

/* ---------- Analysis: repos, languages, score ---------- */

// Returns a sorted COPY. sort() changes the array it's called on, so never sort the original.
export function sortRepos(list, mode) {
  const time = (repo) => Date.parse(repo.updated_at) || 0;
  const byRecent = (a, b) => time(b) - time(a);

  const copy = [...list];

  if (mode === "recent") return copy.sort(byRecent);

  // Most stars first. If stars tie, the more recently updated repo wins.
  return copy.sort(
    (a, b) => (b.stargazers_count || 0) - (a.stargazers_count || 0) || byRecent(a, b)
  );
}

// Count repos per language, e.g. { JavaScript: 5, CSS: 2 }. Null languages are skipped.
function countLanguages(list) {
  return list.reduce((counts, repo) => {
    const language = cleanText(repo.language);
    if (!language) return counts;

    counts[language] = (counts[language] || 0) + 1;
    return counts;
  }, {});
}

// Turn the counts into sorted entries with percentages
export function getLanguageStats(list) {
  const entries = Object.entries(countLanguages(list)); // [["JavaScript", 5], ["CSS", 2]]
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

// Repos pushed to within the last `days` days. Date.parse(null) is NaN, and
// NaN >= anything is false, so repos with no push date are simply not counted.
function countRecentRepos(list, days) {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return list.filter((repo) => Date.parse(repo.pushed_at) >= cutoff).length;
}

function getInsights(user, list, publicRepoCount) {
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
    scoreInputs: {
      repos: publicRepoCount,
      stars: totalStars,
      followers: Number(user.followers) || 0,
      activity: countRecentRepos(list, ACTIVITY_DAYS),
    },
  };
}

// points = min(value / cap, 1) x 25
function calculateScore(inputs) {
  const parts = SCORE_PARTS.map((part) => {
    const value = Math.max(0, Number(inputs[part.key]) || 0);
    const points = Math.min(value / part.cap, 1) * POINTS_PER_PART;
    return { ...part, value, points };
  });

  const score = Math.round(parts.reduce((total, part) => total + part.points, 0));
  return { score, parts };
}

export function getTier(score) {
  const tier = SCORE_TIERS.find((item) => score >= item.min);
  return tier ? tier.label : "";
}

// The one place that turns a profile and its repos into numbers.
// Search and Compare both call this, so they can never disagree.
export function analyzeDeveloper(user, repoList) {
  const totalRepos = Number(user.public_repos) || repoList.length;
  const insights = getInsights(user, repoList, totalRepos);
  const { score, parts } = calculateScore(insights.scoreInputs);
  return { totalRepos, insights, score, parts };
}