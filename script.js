const API_URL = "https://api.github.com/users/";
const REQUEST_TIMEOUT_MS = 10000;

// GitHub usernames: letters, numbers and single hyphens, up to 39 characters
const USERNAME_PATTERN = /^[a-z\d](?:[a-z\d-]{0,38})$/i;

const form = document.getElementById("search-form");
const input = document.getElementById("username");
const searchButton = form.querySelector("button");
const message = document.getElementById("empty-state");
const grid = document.getElementById("card-grid");

// Used to ignore an old response if the user searches again before it arrives
let latestRequest = 0;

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

  const withProtocol = /^https?:\/\//i.test(text) ? text : "https://" + text;
  try {
    const url = new URL(withProtocol);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch (error) {
    return null;
  }
}

/* ---------- Fetching ---------- */

function rateLimitMessage(response) {
  // GitHub sends the reset time as seconds since 1970. The header can be missing.
  const reset = Number(response.headers.get("x-ratelimit-reset"));

  if (reset) {
    const minutes = Math.max(1, Math.ceil((reset * 1000 - Date.now()) / 60000));
    return (
      "GitHub's request limit was reached. Try again in about " +
      minutes +
      (minutes === 1 ? " minute." : " minutes.")
    );
  }
  return "GitHub's request limit was reached. Wait a few minutes and try again.";
}

async function fetchUser(username) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(API_URL + encodeURIComponent(username), {
      signal: controller.signal,
    });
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
    throw new AppError('No GitHub user named "' + username + '". Check the spelling and try again.');
  }
  if (response.status === 403 || response.status === 429) {
    throw new AppError(rateLimitMessage(response));
  }
  if (!response.ok) {
    throw new AppError("GitHub returned an error (" + response.status + "). Try again later.");
  }

  try {
    return await response.json();
  } catch (error) {
    throw new AppError("GitHub sent a response that couldn't be read. Try again.");
  }
}

/* ---------- Messages ---------- */

function showMessage(text, options) {
  const settings = options || {};

  message.replaceChildren();

  if (settings.loading) {
    const spinner = document.createElement("span");
    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");
    message.append(spinner);
  }

  message.append(document.createTextNode(text));
  message.classList.toggle("is-error", Boolean(settings.isError));
  message.hidden = false;
}

function hideMessage() {
  message.hidden = true;
  message.replaceChildren();
  message.classList.remove("is-error");
}

/* ---------- Rendering ---------- */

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
    item.textContent = "Location: " + location;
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
  avatar.alt = "Avatar of " + login;
  avatar.width = 120;
  avatar.height = 120;
  avatar.addEventListener("error", () => avatar.classList.add("is-broken"));

  const name = document.createElement("h3");
  name.className = "card-title";
  name.textContent = cleanText(user.name) || login;

  const loginLink = document.createElement("a");
  loginLink.className = "profile-login";
  loginLink.href = getSafeUrl(user.html_url) || "https://github.com/" + encodeURIComponent(login);
  loginLink.target = "_blank";
  loginLink.rel = "noopener noreferrer";
  loginLink.textContent = "@" + login;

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
  hideMessage();
  grid.replaceChildren(createProfileCard(user));
}

/* ---------- Search ---------- */

async function handleSubmit(event) {
  event.preventDefault(); // stop the page from reloading

  const username = cleanUsername(input.value);
  input.value = username; // show the cleaned-up version

  if (!username) {
    grid.replaceChildren();
    showMessage("Type a GitHub username to search.", { isError: true });
    input.focus();
    return;
  }

  if (!USERNAME_PATTERN.test(username)) {
    grid.replaceChildren();
    showMessage("Enter a valid GitHub username (letters, numbers and hyphens only).", {
      isError: true,
    });
    input.focus();
    return;
  }

  const requestId = ++latestRequest;

  grid.replaceChildren();
  showMessage("Loading " + username + "…", { loading: true });
  searchButton.disabled = true;

  try {
    const user = await fetchUser(username);
    if (requestId !== latestRequest) return; // a newer search replaced this one

    console.log(user);
    renderUser(user);
  } catch (error) {
    if (requestId !== latestRequest) return;

    console.error(error);

    grid.replaceChildren();
    showMessage(
      error instanceof AppError ? error.message : "Something went wrong. Please try again.",
      { isError: true }
    );
  } finally {
    if (requestId === latestRequest) searchButton.disabled = false;
  }
}

// One listener covers both clicking "Search" and pressing Enter
form.addEventListener("submit", handleSubmit);