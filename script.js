const BATTLEFY_API = "https://dtmwra1jsgyb0.cloudfront.net";

const urlInput = document.getElementById("urlInput");
const loadBtn = document.getElementById("loadBtn");
const statusMsg = document.getElementById("statusMsg");
const resultsSection = document.getElementById("resultsSection");
const standingsBody = document.getElementById("standingsBody");
const stageSelect = document.getElementById("stageSelect");
const searchInput = document.getElementById("searchInput");
const exportCsvBtn = document.getElementById("exportCsvBtn");
const fallbackBox = document.getElementById("fallbackBox");
const apiDirectLink = document.getElementById("apiDirectLink");
const rawJsonInput = document.getElementById("rawJsonInput");
const parseJsonBtn = document.getElementById("parseJsonBtn");
const autoRefreshToggle = document.getElementById("autoRefreshToggle");
const refreshIntervalSelect = document.getElementById("refreshIntervalSelect");

let currentStandings = [];
let currentSort = { key: "rank", asc: true };
let activeStageId = null;
let refreshTimerId = null;

function parseBattlefyUrl(raw) {
  const cleaned = (raw || "").trim();
  if (!cleaned) return null;

  // Match /embeds/teams/{tourneyId}/stage/{stageId} or /embeds/{tourneyId}/stage/{stageId}
  const embedMatch = cleaned.match(
    /embeds\/(?:teams\/)?([a-f0-9]{24})(?:\/stage\/([a-f0-9]{24}))?/i
  );
  if (embedMatch) {
    return { tournamentId: embedMatch[1], stageId: embedMatch[2] || null };
  }

  // Match standard tournament URL: battlefy.com/org/slug/{tourneyId}/stage/{stageId}
  const standardMatch = cleaned.match(
    /battlefy\.com\/[^/]+\/[^/]+\/([a-f0-9]{24})(?:\/stage\/([a-f0-9]{24}))?/i
  );
  if (standardMatch) {
    return { tournamentId: standardMatch[1], stageId: standardMatch[2] || null };
  }

  // Match any standalone 24-character ObjectId
  const idMatch = cleaned.match(/([a-f0-9]{24})/i);
  if (idMatch) {
    return { tournamentId: idMatch[1], stageId: null };
  }

  return null;
}

function setStatus(msg, isError = false) {
  statusMsg.textContent = msg;
  statusMsg.className = isError ? "status error" : "status";
}

async function fetchWithFallback(apiUrl) {
  try {
    const res = await fetch(apiUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (_directErr) {
    const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(apiUrl)}`;
    const proxyRes = await fetch(proxyUrl);
    if (!proxyRes.ok) throw new Error("Proxy fetch failed");
    return await proxyRes.json();
  }
}

async function loadTournament() {
  const parsed = parseBattlefyUrl(urlInput.value);
  if (!parsed) {
    setStatus("Could not find a valid Battlefy tournament or embed ID in that link.", true);
    return;
  }

  fallbackBox.classList.add("hidden");
  setStatus("Fetching tournament stages...");

  try {
    const tourneyApi = `${BATTLEFY_API}/tournaments/${parsed.tournamentId}`;
    const tourneyData = await fetchWithFallback(tourneyApi);
    const stages = tourneyData.stages || [];

    if (stages.length === 0) {
      setStatus("No stages found for this tournament.", true);
      return;
    }

    stageSelect.innerHTML = "";
    stages.forEach((st, idx) => {
      const opt = document.createElement("option");
      opt.value = st._id;
      opt.textContent = st.name || `Stage ${idx + 1}`;
      stageSelect.appendChild(opt);
    });

    stageSelect.classList.toggle("hidden", stages.length <= 1);

    const targetStageId = parsed.stageId || stages[0]._id;
    stageSelect.value = targetStageId;
    await loadStageStandings(targetStageId);
  } catch (_err) {
    const fallbackApi = parsed.stageId
      ? `${BATTLEFY_API}/stages/${parsed.stageId}/standings`
      : `${BATTLEFY_API}/tournaments/${parsed.tournamentId}`;
    apiDirectLink.href = fallbackApi;
    fallbackBox.classList.remove("hidden");
    setStatus("Network/CORS error fetching Battlefy API. Use the manual fallback below.", true);
  }
}

async function loadStageStandings(stageId, { silent = false } = {}) {
  if (!stageId) return;
  activeStageId = stageId;

  if (!silent) {
    setStatus("Loading standings...");
  }

  const standingsApi = `${BATTLEFY_API}/stages/${stageId}/standings`;

  try {
    const data = await fetchWithFallback(standingsApi);
    processStandingsData(data);
    const timeLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setStatus(`Loaded ${currentStandings.length} teams (updated ${timeLabel}).`);
  } catch (_err) {
    apiDirectLink.href = standingsApi;
    fallbackBox.classList.remove("hidden");
    setStatus("Failed to load stage standings automatically. Use the manual fallback below.", true);
  }
}

function processStandingsData(rawData) {
  if (!Array.isArray(rawData)) {
    setStatus("Unexpected API response format (expected an array of standings).", true);
    return;
  }

  currentStandings = rawData.map((entry, index) => {
    const teamObj = entry.team || {};
    return {
      rank: entry.place ?? entry.rank ?? index + 1,
      name: teamObj.name || entry.name || "Unknown Team",
      logo: teamObj.logoUrl || "",
      wins: entry.wins ?? entry.matchWins ?? 0,
      losses: entry.losses ?? entry.matchLosses ?? 0,
      points: entry.points ?? entry.score ?? entry.gameWins ?? "-",
      buchholz: entry.buchholz ?? entry.opponentsMatchWinPercentage ?? entry.tiebreaker ?? "-"
    };
  });

  resultsSection.classList.remove("hidden");
  renderTable();
}

function renderTable() {
  const query = searchInput.value.toLowerCase().trim();
  const filtered = currentStandings.filter((row) =>
    row.name.toLowerCase().includes(query)
  );

  filtered.sort((a, b) => {
    const valA = a[currentSort.key];
    const valB = b[currentSort.key];
    if (typeof valA === "number" && typeof valB === "number") {
      return currentSort.asc ? valA - valB : valB - valA;
    }
    return currentSort.asc
      ? String(valA).localeCompare(String(valB))
      : String(valB).localeCompare(String(valA));
  });

  standingsBody.innerHTML = filtered
    .map((row) => {
      const rankClass = row.rank <= 3 ? `rank-${row.rank}` : "";
      const logoHtml = row.logo
        ? `<img src="${row.logo}" class="team-logo" alt="" onerror="this.style.display='none'">`
        : "";
      const tbFormatted =
        typeof row.buchholz === "number" ? row.buchholz.toFixed(2) : row.buchholz;

      return `
        <tr>
          <td class="rank ${rankClass}">#${row.rank}</td>
          <td>
            <div class="team-cell">
              ${logoHtml}
              <span>${escapeHtml(row.name)}</span>
            </div>
          </td>
          <td>${row.wins}</td>
          <td>${row.losses}</td>
          <td><span class="badge">${row.points}</span></td>
          <td>${tbFormatted}</td>
        </tr>
      `;
    })
    .join("");
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[m]));
}

function syncAutoRefresh() {
  if (refreshTimerId) {
    clearInterval(refreshTimerId);
    refreshTimerId = null;
  }

  if (!autoRefreshToggle.checked || !activeStageId) return;

  const intervalMs = Number(refreshIntervalSelect.value) || 30000;
  refreshTimerId = setInterval(() => {
    loadStageStandings(activeStageId, { silent: true });
  }, intervalMs);
}

function applyQueryParams() {
  const params = new URLSearchParams(window.location.search);

  if (params.get("overlay") === "1") {
    document.body.classList.add("overlay-mode");
  }

  const refreshParam = params.get("refresh");
  if (refreshParam && Number(refreshParam) >= 5) {
    const ms = Number(refreshParam) * 1000;
    const matchingOption = Array.from(refreshIntervalSelect.options).find(
      (opt) => Number(opt.value) === ms
    );
    if (matchingOption) {
      refreshIntervalSelect.value = matchingOption.value;
    }
    autoRefreshToggle.checked = true;
  }

  const stageParam = params.get("stage");
  const urlParam = params.get("url");

  if (stageParam && /^[a-f0-9]{24}$/i.test(stageParam.trim())) {
    loadStageStandings(stageParam.trim()).then(syncAutoRefresh);
  } else if (urlParam) {
    urlInput.value = urlParam;
    loadTournament().then(syncAutoRefresh);
  }
}

loadBtn.addEventListener("click", () => {
  loadTournament().then(syncAutoRefresh);
});

urlInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    loadTournament().then(syncAutoRefresh);
  }
});

stageSelect.addEventListener("change", () => {
  loadStageStandings(stageSelect.value).then(syncAutoRefresh);
});

searchInput.addEventListener("input", renderTable);

autoRefreshToggle.addEventListener("change", syncAutoRefresh);
refreshIntervalSelect.addEventListener("change", syncAutoRefresh);

document.querySelectorAll("th[data-sort]").forEach((th) => {
  th.addEventListener("click", () => {
    const key = th.dataset.sort;
    if (currentSort.key === key) {
      currentSort.asc = !currentSort.asc;
    } else {
      currentSort = { key, asc: true };
    }
    renderTable();
  });
});

parseJsonBtn.addEventListener("click", () => {
  try {
    const parsed = JSON.parse(rawJsonInput.value);
    fallbackBox.classList.add("hidden");
    processStandingsData(parsed);
    setStatus(`Rendered ${currentStandings.length} teams from pasted JSON.`);
  } catch (_e) {
    setStatus("Invalid JSON pasted. Make sure you copied the entire page.", true);
  }
});

exportCsvBtn.addEventListener("click", () => {
  if (!currentStandings.length) return;
  const headers = ["Rank", "Team", "Wins", "Losses", "Points", "Tiebreaker"];
  const rows = currentStandings.map((r) => [
    r.rank,
    `"${String(r.name).replace(/"/g, '""')}"`,
    r.wins,
    r.losses,
    r.points,
    r.buchholz
  ]);
  const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "battlefy-standings.csv";
  a.click();
});

applyQueryParams();