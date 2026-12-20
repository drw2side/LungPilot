// Recent sessions, kept only in this browser (localStorage). No server storage, no accounts.
// A record holds the mode, the CT target, the branches visited, the scope pose and the time.
// Resume puts the scope back where it was, in the same mode and target. The server starts a fresh
// session, so its branch checklist starts again from there; the record keeps the earlier count.
const KEY = "lungpilot.sessions.v1", MAX = 8;
const $ = (id) => document.getElementById(id);

export const loadSessions = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } };
const saveAll = (list) => localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));

export function saveSession(rec) {
  const list = loadSessions().filter(r => r.id !== rec.id);
  list.unshift(rec);
  saveAll(list);
}

function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// Draws the list on the start screen. onResume(record) is called with the picked record.
export function renderSessions({ nodules, onResume }) {
  const box = $("recent"), list = loadSessions();
  box.hidden = !list.length;
  const ul = $("recentList");
  ul.innerHTML = "";
  const label = Object.fromEntries(nodules.map(n => [n.id, n.label]));
  for (const r of list) {
    const li = document.createElement("li");
    const ct = r.mode === "ct";
    const what = ct
      ? `CT target: ${label[r.nodule] ?? r.nodule}` + (r.reached ? " · reached" : r.toGo != null ? ` · ${r.toGo} mm to go` : "")
      : `Explore all · ${r.visited.length} of ${r.total} branches`;
    li.innerHTML = `<span class="rs-dot ${ct ? "ct" : ""}"></span><div><b>${what}</b><span class="small">${ago(r.updated)}${r.ctFile ? " · " + r.ctFile : ""}</span></div>`;
    const go = document.createElement("button");
    go.textContent = "Resume";
    go.onclick = () => onResume(r);
    const del = document.createElement("button");
    del.className = "ghost rs-del"; del.textContent = "✕"; del.title = "Remove from this list";
    del.onclick = () => { saveAll(loadSessions().filter(x => x.id !== r.id)); renderSessions({ nodules, onResume }); };
    li.append(go, del);
    ul.appendChild(li);
  }
  $("recentClear").onclick = () => { if (confirm("Remove all recent sessions from this browser?")) { saveAll([]); renderSessions({ nodules, onResume }); } };
}
