import { writeFileSync, readFileSync, mkdirSync, copyFileSync } from "node:fs";

const { NOTION_TOKEN, NOTION_DB } = process.env;

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
const norm = s => s.normalize("NFC").trim().toLowerCase();
const get = (props, name) => props[Object.keys(props).find(k => norm(k) === norm(name))];
const txt = p => (p?.rich_text || p?.title || []).map(t => t.plain_text).join("");
const fmt = d => d ? new Date(d).toLocaleDateString("fr-FR") : "";

async function fetchAll() {
  let out = [], cursor;
  do {
    const r = await fetch(`https://api.notion.com/v1/databases/${NOTION_DB}/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${NOTION_TOKEN}`,
        "Notion-Version": "2022-06-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ start_cursor: cursor, page_size: 100 }),
    });
    if (!r.ok) throw new Error(await r.text());
    const j = await r.json();
    out.push(...j.results);
    cursor = j.has_more ? j.next_cursor : undefined;
  } while (cursor);
  return out;
}

function guestsOf(prop) {
  if (!prop) return [];
  switch (prop.type) {
    case "people": return prop.people.map(u => u.name).filter(Boolean);
    case "multi_select": return prop.multi_select.map(g => g.name);
    case "select": return prop.select ? [prop.select.name] : [];
    default: return txt(prop).split(/[,;]/).map(s => s.trim()).filter(Boolean);
  }
}

const link = (label, url) =>
  `<li><a href="${esc(url)}" rel="noopener" target="_blank">${esc(label)}</a></li>`;

function recosOf(prop) {
  if (!prop) return "";
  if (prop.type === "url") return prop.url ? link(prop.url, prop.url) : "";
  const segs = prop.rich_text || [];
  const text = segs.map(t =>
    t.href && !/^https?:\/\//.test(t.plain_text.trim())
      ? `${t.plain_text} | ${t.href}`
      : t.plain_text
  ).join("");
  return text.split("\n").map(line => {
    const clean = line.trim();
    if (!clean) return "";
    const m = clean.match(/https?:\/\/\S+/);
    if (!m) return `<li>${esc(clean)}</li>`;
    const url = m[0];
    let label = clean.replace(url, "").replace(/^[\s|–—:-]+|[\s|–—:-]+$/g, "");
    if (!label) { try { label = new URL(url).hostname; } catch { label = url; } }
    return link(label, url);
  }).join("");
}

const all = await fetchAll();
if (all.length) console.log("Colonnes détectées :", Object.keys(all[0].properties).join(", "));

const pages = all
  .filter(pg => get(pg.properties, "Publié")?.checkbox)
  .sort((a, b) =>
    (get(b.properties, "Date")?.date?.start || "").localeCompare(get(a.properties, "Date")?.date?.start || ""));
console.log(`${all.length} lignes lues, ${pages.length} publiées`);

const guestSet = new Set();

const html = pages.map(({ properties: p }) => {
  const title = txt(get(p, "Nom épisode"));
  const n = get(p, "Numéro")?.number ?? "";
  const date = get(p, "Date")?.date?.start ?? "";
  const guests = guestsOf(get(p, "Invités"));
  guests.forEach(g => guestSet.add(g));
  const recap = txt(get(p, "Récap"));
  const recos = recosOf(get(p, "Recommandations"));

  return `
<details class="ep" data-n="${n}" data-date="${esc(date)}" data-guests="${esc(guests.join("|"))}"
  data-q="${esc((title + " " + guests.join(" ") + " " + recap).toLowerCase())}">
  <summary>
    <span class="mono">#${n}</span>
    <b>${esc(title)}</b>
    <span class="mono">${fmt(date)}</span>
    <span class="tags">${guests.map(g => `<i>${esc(g)}</i>`).join("")}</span>
  </summary>
  <div class="body">
    <p>${esc(recap)}</p>
    ${recos ? `<h4>Recommandations</h4><ul>${recos}</ul>` : ""}
  </div>
</details>`;
}).join("\n");

const chips = [...guestSet].sort((a, b) => a.localeCompare(b, "fr"))
  .map(g => `<button class="chip" data-g="${esc(g)}">${esc(g)}</button>`).join("");

mkdirSync("dist", { recursive: true });
writeFileSync("dist/index.html",
  readFileSync("template.html", "utf8")
    .replace("{{CHIPS}}", chips)
    .replace("{{EPISODES}}", html));
copyFileSync("cover.jpg", "dist/cover.jpg");
