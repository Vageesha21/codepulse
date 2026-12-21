const API_URL = "https://api.github.com/users/";

const form = document.getElementById("search-form");
const input = document.getElementById("username");
const searchButton = form.querySelector("button");
const message = document.getElementById("empty-state");
const grid = document.getElementById("card-grid");

// Used to ignore an old response if the user searches again before it arrives
let latestRequest = 0;

/* ---------- Fetching ---------- */

async function fetchUser(username) {
  const response = await fetch(API_URL + encodeURIComponent(username));

  if (response.status === 404) {
    throw new Error('No GitHub user named "' + username + '".');
  }
  if (response.status === 403 || response.status === 429) {
    throw new Error(
      "GitHub's request limit was reached. Wait a few minutes and try again."
    );
  }
  if (!response.ok) {
    throw new Error("GitHub returned an error (" + response.status + "). Try again.");
  }

  return response.json();
}

/* ---------- Messages ---------- */

function showMessage(text, isError) {
  message.textContent = text;
  message.classList.toggle("is-error", Boolean(isError));
  message.hidden = false;
}

function hideMessage() {
  message.hidden = true;
  message.textContent = "";
  message.classList.remove("is-error");
}

/* ---------- Rendering ---------- */

function createStat(label, value) {
  const wrapper = document.createElement("div");
  wrapper.className = "stat";

  const term = document.createElement("dt");
  term.textContent = label;

  const description = document.createElement("dd");
  description.textContent = Number(value).toLocaleString();

  wrapper.append(description, term);
  return wrapper;
}

function createProfileCard(user) {
  const card = document.createElement("article");
  card.className = "card profile-card";

  const avatar = document.createElement("img");
  avatar.className = "profile-avatar";
  avatar.src = user.avatar_url;
  avatar.alt = "Avatar of " + user.login;
  avatar.width = 120;
  avatar.height = 120;

  const name = document.createElement("h3");
  name.className = "card-title";
  name.textContent = user.name || user.login;

  const login = document.createElement("a");
  login.className = "profile-login";
  login.href = user.html_url;
  login.target = "_blank";
  login.rel = "noopener noreferrer";
  login.textContent = "@" + user.login;

  const bio = document.createElement("p");
  bio.className = "card-text";
  bio.textContent = user.bio || "This user hasn't added a bio.";

  const stats = document.createElement("dl");
  stats.className = "profile-stats";
  stats.append(
    createStat("Followers", user.followers),
    createStat("Following", user.following),
    createStat("Public repos", user.public_repos)
  );

  card.append(avatar, name, login, bio, stats);
  return card;
}

function renderUser(user) {
  hideMessage();
  grid.replaceChildren(createProfileCard(user));
}

/* ---------- Search ---------- */

async function handleSubmit(event) {
  event.preventDefault(); // stop the page from reloading

  const username = input.value.trim();

  // GitHub usernames: letters, numbers and hyphens, up to 39 characters
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(username)) {
    grid.replaceChildren();
    showMessage(
      "Enter a valid GitHub username (letters, numbers and hyphens only).",
      true
    );
    return;
  }

  const requestId = ++latestRequest;

  grid.replaceChildren();
  showMessage("Loading " + username + "…", false);
  searchButton.disabled = true;

  try {
    const user = await fetchUser(username);
    if (requestId !== latestRequest) return; // a newer search replaced this one

    console.log(user); // look at this in DevTools → Console
    renderUser(user);
  } catch (error) {
    if (requestId !== latestRequest) return;

    console.error(error);

    // fetch() itself throws a TypeError when the network is down
    const text =
      error instanceof TypeError
        ? "Couldn't reach GitHub. Check your internet connection and try again."
        : error.message;

    grid.replaceChildren();
    showMessage(text, true);
  } finally {
    if (requestId === latestRequest) searchButton.disabled = false;
  }
}

// One listener covers both clicking "Search" and pressing Enter
form.addEventListener("submit", handleSubmit);
