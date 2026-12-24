const API_URL = "https://api.github.com/users/";
const REQUEST_TIMEOUT_MS = 10000;
const PAGE_SIZE = 6;       // repos shown at first, and added per "Show more" click
const MAX_REPOS = 100;     // the most GitHub returns in one request
const TOP_LANGUAGES = 5;   // languages shown in the statistics

// GitHub usernames: letters, numbers and single hyphens, up to 39 characters
const USERNAME_PATTERN = /^[a-z\d](?:[a-z\d-]{0,38})$/i;

const form = document.getElementById("search-form");
const input = document.getElementById("username");
const searchButton = form.querySelector("button");
const message = document.getElementById("empty-state");
const grid = document.getElementById("card-grid");

const languagesSection = document.getElementById("languages");
const languageList = document.getElementById("language-list");
const languageNote = document.getElementById("language-note");

const reposSection = document.getElementById("repos");
const reposMessage = document.getElementById("repos-message");
const sortField = document.getElementById("sort-field");
const sortSelect = document.getElementById("repo-sort");
const repoGrid = document.getElementById("repo-grid");
const repoNote = document.getElementById("repo-note");
const showMoreButton = document.getElementById("show-more");

// Used to ignore an old response if the user searches again before it arrives
let latestRequest = 0;

// Repository state
let repos = [];
let totalPublicRepos = 0;
let sortMode = "stars";
let visibleCount = PAGE_SIZE;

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

function fetchUser(username) {
  return fetchJson(
    `${API_URL}${encodeURIComponent(username)}`,
    `No GitHub user named "${username}". Check the spelling and try again.`
  );
}

async function fetchRepos(username) {
  const data = await fetchJson(
    `${API_URL}${encodeURIComponent(username)}/repos?per_page=${MAX_REPOS}&sort=updated`,
    "Couldn't find repositories for this user."
  );
  return Array.isArray(data) ? data : [];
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
  repos = [];
  totalPublicRepos = 0;
  visibleCount = PAGE_SIZE;

  clearLanguages();

  reposSection.hidden = true;
  hideMessage(reposMessage);
  repoGrid.replaceChildren();
  repoNote.hidden = true;
  showMoreButton.hidden = true;
  sortField.hidden = false;
}

async function loadRepos(username, publicRepoCount, requestId) {
  clearRepos();
  reposSection.hidden = false;
  showMessage(reposMessage, "Loading repositories…", { loading: true });

  try {
    const data = await fetchRepos(username);
    if (requestId !== latestRequest) return; // a newer search replaced this one

    console.log(data);
    repos = data;
    totalPublicRepos = Number(publicRepoCount) || data.length;
    visibleCount = PAGE_SIZE;

    if (repos.length === 0) {
      sortField.hidden = true;
      showMessage(reposMessage, "This user has no public repositories yet.");
      return;
    }

    hideMessage(reposMessage);
    renderLanguages();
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

/* ---------- Search ---------- */

async function handleSubmit(event) {
  event.preventDefault(); // stop the page from reloading

  const username = cleanUsername(input.value);
  input.value = username; // show the cleaned-up version

  clearRepos();

  if (!username) {
    grid.replaceChildren();
    showMessage(message, "Type a GitHub username to search.", { isError: true });
    input.focus();
    return;
  }

  if (!USERNAME_PATTERN.test(username)) {
    grid.replaceChildren();
    showMessage(message, "Enter a valid GitHub username (letters, numbers and hyphens only).", {
      isError: true,
    });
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

    // Not awaited on purpose: the profile is already on screen, and the
    // repos fill in below it. loadRepos handles its own errors.
    loadRepos(username, user.public_repos, requestId);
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

sortSelect.value = sortMode;