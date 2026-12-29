/* api.js: everything that talks to GitHub, plus the sessionStorage cache. */

import {
  MAX_REPOS,
  listKeys,
  pluralize,
  readJson,
  removeKey,
  writeJson,
} from "./utils.js";

const API_URL = "https://api.github.com/users/";
const REQUEST_TIMEOUT_MS = 10000;
const ACTIVITY_FETCH = 30;

const CACHE_PREFIX = "codepulse:cache:v1:";
const CACHE_TTL_MS = 10 * 60 * 1000; // saved answers expire after 10 minutes

// An error whose message is safe and friendly to show to the user
export class AppError extends Error {}

/* ---------- Cache (sessionStorage: cleared when the tab closes) ---------- */

function readCache(key) {
  const entry = readJson("sessionStorage", key);
  if (!entry || typeof entry.time !== "number" || !("data" in entry)) return null;

  if (Date.now() - entry.time > CACHE_TTL_MS) {
    removeKey("sessionStorage", key); // too old
    return null;
  }
  return entry.data;
}

function clearCache() {
  listKeys("sessionStorage", CACHE_PREFIX).forEach((key) => removeKey("sessionStorage", key));
}

function writeCache(key, data) {
  const entry = { time: Date.now(), data };

  if (!writeJson("sessionStorage", key, entry)) {
    // Storage may be full: clear the old entries and try once more
    clearCache();
    writeJson("sessionStorage", key, entry);
  }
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

// Look in the cache first. On a miss, fetch, slim the data down, and save it.
async function cachedFetch(url, notFoundMessage, transform = (data) => data) {
  const key = CACHE_PREFIX + url.toLowerCase(); // "Octocat" and "octocat" share an entry

  const cached = readCache(key);
  if (cached !== null) {
    console.log("[cache] hit:", url);
    return cached;
  }

  const data = transform(await fetchJson(url, notFoundMessage));
  writeCache(key, data);
  return data;
}

// The same wording for every "no such user" error, whichever request finds out first
function notFoundMessage(username) {
  return `No GitHub user named "${username}". Check the spelling and try again.`;
}

/* ---------- Trimming responses ---------- */
// GitHub sends far more fields than the app uses. Keeping only what we need
// makes the cache about 10 times smaller, so it doesn't run out of space.

function slimRepo(repo) {
  return {
    name: repo.name,
    description: repo.description,
    language: repo.language,
    stargazers_count: repo.stargazers_count,
    forks_count: repo.forks_count,
    html_url: repo.html_url,
    updated_at: repo.updated_at,
    pushed_at: repo.pushed_at,
  };
}

function slimEvent(event) {
  const payload = event.payload || {};
  const pullRequest = payload.pull_request || {};

  return {
    type: event.type,
    created_at: event.created_at,
    repo: { name: event.repo && event.repo.name },
    payload: {
      action: payload.action,
      number: payload.number,
      ref: payload.ref,
      ref_type: payload.ref_type,
      size: payload.size ?? (Array.isArray(payload.commits) ? payload.commits.length : undefined),
      pull_request: { number: pullRequest.number, merged: pullRequest.merged },
      issue: { number: payload.issue && payload.issue.number },
      release: { tag_name: payload.release && payload.release.tag_name },
    },
  };
}

/* ---------- Public functions ---------- */

export function fetchUser(username) {
  return cachedFetch(
    `${API_URL}${encodeURIComponent(username)}`,
    notFoundMessage(username)
  );
}

export function fetchRepos(username) {
  return cachedFetch(
    `${API_URL}${encodeURIComponent(username)}/repos?per_page=${MAX_REPOS}&sort=updated`,
    notFoundMessage(username),
    (data) => (Array.isArray(data) ? data.map(slimRepo) : [])
  );
}

export function fetchEvents(username) {
  return cachedFetch(
    `${API_URL}${encodeURIComponent(username)}/events/public?per_page=${ACTIVITY_FETCH}`,
    "Couldn't find activity for this user.",
    (data) => (Array.isArray(data) ? data.map(slimEvent) : [])
  );
}
