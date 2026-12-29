/* ui.js: everything that reads from or writes to the page (except charts). */

import {
  MAX_REPOS,
  PAGE_SIZE,
  TOP_LANGUAGES,
  analyzeDeveloper,
  cleanText,
  formatAccountAge,
  formatAverage,
  formatDate,
  formatNumber,
  formatPercent,
  getLanguageStats,
  getSafeUrl,
  getTier,
  pluralize,
  sortRepos,
  timeAgo,
  writeJson,
} from "./utils.js";

const ACTIVITY_COUNT = 10;
const THEME_KEY = "codepulse:theme";

// Contribution graph image (third-party service). The color is a hex code without "#".
const GRAPH_URL = "https://ghchart.rshah.org/";
const GRAPH_COLOR = "3ddc97";
const GRAPH_NOTE =
  "Image from ghchart.rshah.org, a free third-party service. It receives the username when your browser loads the image.";

const STYLE_COUNT = 2; // Compare uses chart colors 1 and 2 (CSS --chart-1, --chart-2)

const $ = (id) => document.getElementById(id);

/* ---------- Page elements ---------- */

const themeToggle = $("theme-toggle");
const tabList = $("tab-list");

const form = $("search-form");
const input = $("username");
const searchButton = $("search-button");
const message = $("empty-state");
const recent = $("recent");
const recentList = $("recent-list");
const recentClear = $("recent-clear");
const grid = $("card-grid");

const insightsSection = $("insights");
const scoreValue = $("score-value");
const scoreTier = $("score-tier");
const scoreBarFill = $("score-bar-fill");
const scoreInfo = $("score-info");
const scoreInfoButton = $("score-info-button");
const scorePanel = $("score-panel");
const scoreParts = $("score-parts");
const insightGrid = $("insight-grid");
const insightsNote = $("insights-note");

const languagesSection = $("languages");
const languageList = $("language-list");
const languageNote = $("language-note");

const activitySection = $("activity");
const activityMessage = $("activity-message");
const timeline = $("timeline");
const activityNote = $("activity-note");

const graphSection = $("graph");
const graphFrame = $("graph-frame");
const graphImage = $("graph-image");
const graphNote = $("graph-note");

const reposSection = $("repos");
const reposMessage = $("repos-message");
const sortField = $("sort-field");
const sortSelect = $("repo-sort");
const repoGrid = $("repo-grid");
const repoNote = $("repo-note");
const showMoreButton = $("show-more");

const compareForm = $("compare-form");
const compareInputs = [$("compare-a"), $("compare-b")];
const compareButton = $("compare-button");
const compareMessage = $("compare-message");
const compareResults = $("compare-results");
const compareSummary = $("compare-summary");
const compareProfiles = $("compare-profiles");
const compareHead = $("compare-head");
const compareBody = $("compare-body");
const compareNote = $("compare-note");

const shareSearch = {
  row: $("share-search-row"),
  button: $("share-search"),
  status: $("share-search-status"),
};
const shareCompare = {
  row: $("share-compare-row"),
  button: $("share-compare"),
  status: $("share-compare-status"),
};

// The elements main.js needs for event listeners and messages
export const els = {
  themeToggle,
  form,
  input,
  searchButton,
  message,
  recentList,
  recentClear,
  sortSelect,
  showMoreButton,
  compareForm,
  compareInputs,
  compareButton,
  compareMessage,
  shareSearch,
  shareCompare,
};

/* ---------- Messages ---------- */

export function showMessage(element, text, options) {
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

export function hideMessage(element) {
  element.hidden = true;
  element.replaceChildren();
  element.classList.remove("is-error");
}

/* ---------- Theme ---------- */

export function getTheme() {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

// The <head> script already chose the theme; this keeps the toggle button in sync
export function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  themeToggle.setAttribute("aria-pressed", String(theme === "dark"));
}

export function toggleTheme() {
  const next = getTheme() === "dark" ? "light" : "dark";
  setTheme(next);
  writeJson("localStorage", THEME_KEY, next);
  return next;
}

/* ---------- Tabs ---------- */

const TABS = [
  { name: "search", tab: $("tab-search"), panel: $("panel-search") },
  { name: "compare", tab: $("tab-compare"), panel: $("panel-compare") },
];

export function selectTab(name, moveFocus) {
  const selected = TABS.find((item) => item.name === name) || TABS[0];

  TABS.forEach(({ tab, panel }) => {
    const active = tab === selected.tab;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1; // only the active tab is in the Tab key order
    panel.hidden = !active;
  });

  if (moveFocus) selected.tab.focus();
}

// Clicks and arrow keys both end up calling onChange(tabName)
export function bindTabs(onChange) {
  TABS.forEach(({ name, tab }) => {
    tab.addEventListener("click", () => {
      selectTab(name, false);
      onChange(name);
    });
  });

  tabList.addEventListener("keydown", (event) => {
    const current = TABS.findIndex(({ tab }) => tab === event.target);
    if (current === -1) return;

    let next = -1;
    if (event.key === "ArrowRight") next = (current + 1) % TABS.length;
    else if (event.key === "ArrowLeft") next = (current - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;

    if (next === -1) return;

    event.preventDefault();
    selectTab(TABS[next].name, true);
    onChange(TABS[next].name);
  });
}

/* ---------- Recent searches and share buttons ---------- */

export function renderRecent(list) {
  recent.hidden = list.length === 0;

  recentList.replaceChildren(
    ...list.map((name) => {
      const item = document.createElement("li");

      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.dataset.username = name;
      chip.textContent = name;
      chip.setAttribute("aria-label", `Search ${name} again`);

      item.append(chip);
      return item;
    })
  );
}

export function showShareRow(share) {
  share.row.hidden = false;
}

export function hideShareRow(share) {
  share.row.hidden = true;
  share.status.textContent = "";
  share.button.textContent = "Copy share link";
}

const shareTimers = new WeakMap();

export function showShareFeedback(share, copied) {
  share.button.textContent = copied ? "Link copied" : "Copy share link";
  share.status.textContent = copied
    ? "Link copied to clipboard."
    : "Couldn't copy automatically. Copy the link from your address bar.";

  clearTimeout(shareTimers.get(share));
  shareTimers.set(
    share,
    setTimeout(() => {
      share.button.textContent = "Copy share link";
      share.status.textContent = "";
    }, 3000)
  );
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

export function renderUser(user) {
  hideMessage(message);
  grid.replaceChildren(createProfileCard(user));
}

export function clearUser() {
  grid.replaceChildren();
}

/* ---------- Developer insights ---------- */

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

export function renderInsights(profile, repos) {
  const { totalRepos, insights, score, parts } = analyzeDeveloper(profile, repos);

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
  if (totalRepos > repos.length) {
    insightsNote.textContent = `Stars, forks and languages come from the ${repos.length} most recently updated repositories (of ${totalRepos.toLocaleString()}). The repository count in the score uses the full total.`;
    insightsNote.hidden = false;
  } else {
    insightsNote.hidden = true;
    insightsNote.textContent = "";
  }

  insightsSection.hidden = false;
}

export function clearInsights() {
  insightsSection.hidden = true;
  insightGrid.replaceChildren();
  scoreParts.replaceChildren();
  insightsNote.hidden = true;
  insightsNote.textContent = "";
  setScorePanel(false);
}

scoreInfoButton.addEventListener("click", () => setScorePanel(scorePanel.hidden));

// Esc closes the explanation and returns focus to its button
scoreInfo.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !scorePanel.hidden) {
    setScorePanel(false);
    scoreInfoButton.focus();
  }
});

/* ---------- Language statistics ---------- */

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

export function renderLanguages(repos) {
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

export function clearLanguages() {
  languagesSection.hidden = true;
  languageList.replaceChildren();
  languageNote.textContent = "";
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
  return Number.isFinite(size) && size > 0 ? size : 0;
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

export function showActivityLoading() {
  activitySection.hidden = false;
  timeline.hidden = true;
  timeline.replaceChildren();
  activityNote.hidden = true;
  showMessage(activityMessage, "Loading recent activity…", { loading: true });
}

export function showActivityError(text) {
  activitySection.hidden = false;
  timeline.hidden = true;
  timeline.replaceChildren();
  activityNote.hidden = true;
  showMessage(activityMessage, text, { isError: true });
}

export function renderActivity(events) {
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

export function clearActivity() {
  activitySection.hidden = true;
  hideMessage(activityMessage);
  timeline.hidden = true;
  timeline.replaceChildren();
  activityNote.hidden = true;
  activityNote.textContent = "";
}

/* ---------- Contribution graph (image) ---------- */

export function renderGraph(login) {
  graphSection.hidden = false;
  graphFrame.hidden = false;
  graphNote.textContent = "Loading contribution graph…";
  graphImage.alt = `Contribution graph for ${login}`;
  graphImage.src = `${GRAPH_URL}${GRAPH_COLOR}/${encodeURIComponent(login)}`;
}

export function clearGraph() {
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

export function showReposLoading() {
  reposSection.hidden = false;
  sortField.hidden = false;
  repoGrid.replaceChildren();
  repoNote.hidden = true;
  showMoreButton.hidden = true;
  showMessage(reposMessage, "Loading repositories…", { loading: true });
}

// For "no repositories" and for errors: hides the sort box, list and button
export function showReposMessage(text, options) {
  reposSection.hidden = false;
  sortField.hidden = true;
  repoGrid.replaceChildren();
  repoNote.hidden = true;
  showMoreButton.hidden = true;
  showMessage(reposMessage, text, options);
}

// Rebuilds the repo list from the repos, the sort mode and the visible count
export function renderRepos(repos, sortMode, visibleCount, totalPublicRepos) {
  const sorted = sortRepos(repos, sortMode);
  const visible = sorted.slice(0, visibleCount);
  const remaining = sorted.length - visible.length;

  reposSection.hidden = false;
  sortField.hidden = false;
  hideMessage(reposMessage);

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

// Keep keyboard focus useful: jump to the first newly added card's link
export function focusRepo(index) {
  const card = repoGrid.children[index];
  const link = card && card.querySelector("a");
  if (link) link.focus();
}

export function clearReposSection() {
  reposSection.hidden = true;
  hideMessage(reposMessage);
  repoGrid.replaceChildren();
  repoNote.hidden = true;
  showMoreButton.hidden = true;
  sortField.hidden = false;
}

/* ---------- Compare mode ---------- */

// The rows that get a winner. Each one says how to read its number from a
// developer object and how to display it.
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

function createCompareProfile(dev, index) {
  const login = cleanText(dev.user.login);

  const card = document.createElement("article");
  card.className = "compare-profile";
  card.style.setProperty("--swatch", `var(--chart-${index + 1})`);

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
    cell.style.setProperty("--swatch", `var(--chart-${(index % STYLE_COUNT) + 1})`);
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

// Draws the profiles, the table and the summary. Returns the two usernames.
export function renderCompare(devs) {
  const logins = devs.map((dev) => cleanText(dev.user.login));

  hideMessage(compareMessage);
  compareResults.hidden = false;

  compareProfiles.replaceChildren(...devs.map(createCompareProfile));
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

  return logins;
}

export function clearCompare() {
  compareResults.hidden = true;
  compareProfiles.replaceChildren();
  compareHead.replaceChildren();
  compareBody.replaceChildren();
  compareSummary.textContent = "";
  compareNote.hidden = true;
  compareNote.textContent = "";
  hideShareRow(shareCompare);
}
