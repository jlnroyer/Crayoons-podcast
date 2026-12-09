import { writeFileSync, readFileSync, mkdirSync, copyFileSync } from "node:fs";

const { NOTION_TOKEN, NOTION_DB } = process.env;
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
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
      body: JSON.stringify({
        start_cursor: cursor,
        page_size: 100,
        filter: { property: "Publié", checkbox: { equals: true } },
        sorts: [{ property: "Date", direction: "descending" }],
      }),
    });
    if (!r.ok) throw new Error(await r.text());
    const j = await r.json();
    out.push(...j.results);
    cursor = j.has_more ? j.next_cursor : undefined;
  } while (cursor);
  return out;
}

const link = (label, url) =>
  /^https?:\/\//.test(url) ? `<li><a href="${esc(url)}" rel="noopener" target="_blank">${esc(label)}</a></li>` : "";

const pages = await fetchAll();
const guestSet = new Set();

const html = pages.map(({ properties: p }) => {
  const n = p["N°"]?.number ?? "";
  const date = p.Date?.date?.start ?? "";
  const guests = (p["Invités"]?.multi_select || []).map(g => g.name);
  guests.forEach(g => guestSet.add(g));

  const plateformes = ["Spotify", "Apple", "YouTube"]
    .map(k => link(k, p[k]?.url)).join("");
  const recos = txt(p.Recos).split("\n").map(l => {
    const [t, u] = l.split("|").map(s => s.trim());
    return u ? link(t, u) : "";
  }).join("");

  const title = txt(p.Titre);
  return `
<details class="ep" data-n="${n}" data-date="${esc(date)}" data-guests="${esc(guests.join("|"))}"
  data-q="${esc((title + " " + guests.join(" ") + " " + txt(p["Récap"])).toLowerCase())}">
  <summary>
    <span class="mono">#${n}</span>
    <b>${esc(title)}</b>
    <span class="mono">${fmt(date)}</span>
    <span class="tags">${guests.map(g => `<i>${esc(g)}</i>`).join("")}</span>
  </summary>
  <div class="body">
    <p>${esc(txt(p["Récap"]))}</p>
    ${plateformes ? `<h4>Écouter</h4><ul>${plateformes}</ul>` : ""}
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
