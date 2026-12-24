import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { ExternalLink, Plus, Search, Trash2 } from "lucide-react";
import { buildIndex, csvCell, duty, officialUrl, plainCell, rateText, search } from "./tariff.ts";
import type { Index, Tariff, TariffData } from "./tariff.ts";
import "./style.css";

type Item = { id: string; label: string; code: string; value: string };
const STORE = "tariff-checker-items";
const EXAMPLES = ["Laptop", "Rice", "Car tyre", "Solar panel", "8517.13"];

// Embedded viewers (such as a sandboxed preview) block downloads, so offer only Copy there.
const canDownload = window.self === window.top;

const money = (n: number) => n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const range = (d: { min: number; max: number }) => (d.min === d.max ? money(d.min) : `${money(d.min)} – ${money(d.max)}`);
const newItem = (label: string, code: string): Item => ({ id: crypto.randomUUID?.() ?? String(Math.random()), label, code, value: "" });

function loadItems(): Item[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((i) => i && ["id", "label", "code", "value"].every((key) => typeof i[key] === "string"));
  } catch {
    return [];
  }
}

function Official({ query, children }: { query: string; children: string }) {
  return (
    <a className="official" href={officialUrl(query)} target="_blank" rel="noreferrer">
      {children} <ExternalLink size={14} aria-hidden />
    </a>
  );
}

function Rate({ tariff }: { tariff: Tariff }) {
  const free = !tariff.hasOtherRate && tariff.max === 0;
  return <span className={`rate${free ? " free" : ""}`}>{rateText(tariff)}</span>;
}

function note(t: Tariff) {
  if (t.hasOtherRate) return "Some or all of this code is not charged as a simple percentage, for example per unit. Check the official rate.";
  if (t.min !== t.max) return `The rate depends on which of ${t.lines} national codes applies.`;
  return "";
}

function Results({ index, query, onAdd }: { index: Index; query: string; onAdd: (t: Tariff) => void }) {
  const [shown, setShown] = useState(20);
  const results = useMemo(() => search(index, query, 200), [index, query]);
  useEffect(() => setShown(20), [query]);
  if (!results.length)
    return (
      <div className="empty" role="status">
        <p>Nothing matches “{query}”. Try a more general word, or what the item is made of.</p>
        <Official query={query}>Search on the Customs website</Official>
      </div>
    );
  return (
    <>
      <p className="count" role="status">
        {results.length === 200 ? "First 200 matches" : `${results.length} ${results.length === 1 ? "match" : "matches"}`}
      </p>
      <ul className="results">
        {results.slice(0, shown).map((t) => (
          <li key={t.code}>
            <div className="what">
              <span className="code">{t.code}</span>
              <p className="name">{t.name}</p>
              <p className="chapter">{t.chapter}</p>
              {note(t) && <p className="note">{note(t)}</p>}
              <Official query={t.code}>Current official rate</Official>
            </div>
            <Rate tariff={t} />
            <button onClick={() => onAdd(t)} aria-label={`Add ${t.code} to my list`}>
              <Plus size={16} aria-hidden /> Add
            </button>
          </li>
        ))}
      </ul>
      {shown < results.length && <button onClick={() => setShown(shown + 20)}>Show more</button>}
    </>
  );
}

function ItemRow({ index, item, onChange, onRemove }: {
  index: Index; item: Item; onChange: (change: Partial<Item>) => void; onRemove: () => void;
}) {
  const tariff = index.byCode.get(item.code);
  const options = useMemo(() => {
    const found = search(index, item.label, 12);
    return tariff && !found.includes(tariff) ? [tariff, ...found] : found;
  }, [index, item.label, tariff]);
  const owed = tariff && item.value !== "" ? duty(tariff, Number(item.value)) : null;
  return (
    <tr>
      <td className="pick">
        <strong>{item.label}</strong>
        {options.length > 0 ? (
          <select aria-label={`HS code for ${item.label}`} value={item.code} onChange={(e) => onChange({ code: e.target.value })}>
            {!tariff && <option value="">Choose a code</option>}
            {options.map((t) => <option key={t.code} value={t.code}>{t.code} · {t.name}</option>)}
          </select>
        ) : <span className="note">No match found. Search for it with another word.</span>}
        {tariff && <span className="full">{tariff.name}</span>}
        {tariff && note(tariff) && <span className="note">{note(tariff)}</span>}
        <Official query={tariff?.code ?? item.label}>{tariff ? "Current official rate" : "Search on the Customs website"}</Official>
      </td>
      <td data-label="Rate">{tariff ? <Rate tariff={tariff} /> : "–"}</td>
      <td data-label="Value (MVR)">
        <input type="number" min="0" step="0.01" inputMode="decimal" placeholder="0.00" value={item.value}
          aria-label={`Value of ${item.label} in MVR`} onChange={(e) => onChange({ value: e.target.value })} />
      </td>
      <td data-label="Est. duty" className="num">{owed ? range(owed) : "–"}</td>
      <td><button className="icon" onClick={onRemove} aria-label={`Remove ${item.label}`}><Trash2 size={18} aria-hidden /></button></td>
    </tr>
  );
}

function Checker({ index }: { index: Index }) {
  const [tab, setTab] = useState<"search" | "list">("search");
  const [query, setQuery] = useState("");
  const [paste, setPaste] = useState("");
  const [items, setItems] = useState(loadItems);
  const [cleared, setCleared] = useState<Item[]>([]);
  const [copied, setCopied] = useState("");
  useEffect(() => {
    try { localStorage.setItem(STORE, JSON.stringify(items)); } catch { /* storage can be blocked; the list still works */ }
  }, [items]);

  const priced = items.map((i) => {
    const tariff = index.byCode.get(i.code);
    return { item: i, tariff, owed: tariff && i.value !== "" ? duty(tariff, Number(i.value)) : null };
  });
  const counted = priced.flatMap((p) => p.owed ?? []);
  const total = counted.reduce((sum, d) => ({ min: sum.min + d.min, max: sum.max + d.max }), { min: 0, max: 0 });
  const missing = items.length - counted.length;

  function addPasted() {
    const lines = paste.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 200);
    setItems([...items, ...lines.map((l) => newItem(l, search(index, l, 1)[0]?.code ?? ""))]);
    setPaste("");
  }
  function exportRows() {
    return [
      ["Item", "HS code", "Description", `Rate (${index.year})`, "Value (MVR)", "Est. duty low", "Est. duty high"],
      ...priced.map(({ item, tariff, owed }) => [
        item.label, item.code, tariff?.name ?? "", tariff ? rateText(tariff) : "", item.value, owed?.min ?? "", owed?.max ?? "",
      ]),
    ];
  }
  async function copy() {
    // Tab-separated text pastes into spreadsheets as columns.
    const text = exportRows().map((r) => r.map(plainCell).join("\t")).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copied. Paste it into a spreadsheet or message.");
    } catch {
      setCopied("Copying was blocked by the browser.");
    }
  }
  function download() {
    const url = URL.createObjectURL(new Blob(["\uFEFF" + exportRows().map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: "tariff-check.csv" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <p className="warning">
        <strong>Rates here are from {index.year}.</strong> Some have changed since. Use them to find the right code, then open the
        current official rate before you ship or pay.
      </p>
      <nav aria-label="Views">
        <button aria-current={tab === "search" ? "page" : undefined} onClick={() => setTab("search")}>Search</button>
        <button aria-current={tab === "list" ? "page" : undefined} onClick={() => setTab("list")}>
          My list{items.length > 0 && ` (${items.length})`}
        </button>
      </nav>

      {tab === "search" ? (
        <section>
          <label htmlFor="q">Item name or HS code</label>
          <div className="searchbox">
            <Search size={20} aria-hidden />
            <input id="q" type="search" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {query.trim() ? (
            <Results index={index} query={query.trim()} onAdd={(t) => {
              const typed = query.trim();
              setItems([...items, newItem(/[a-z]/i.test(typed) ? typed : t.name.slice(0, 60), t.code)]);
            }} />
          ) : (
            <p className="examples">Try {EXAMPLES.map((e) => <button key={e} onClick={() => setQuery(e)}>{e}</button>)}</p>
          )}
        </section>
      ) : (
        <section>
          <label htmlFor="paste">Add several items, one per line</label>
          <textarea id="paste" rows={4} value={paste} placeholder={"Laptop\nCar tyre\n8517.13"} onChange={(e) => setPaste(e.target.value)} />
          <button className="primary" disabled={!paste.trim()} onClick={addPasted}>Check items</button>
          {items.length === 0 && cleared.length > 0 && (
            <p role="status">List cleared. <button onClick={() => { setItems(cleared); setCleared([]); }}>Undo</button></p>
          )}
          {items.length > 0 && (
            <>
              <p className="hint">Codes are matched from the item name, so confirm each one. Enter the CIF value: goods, insurance and freight.</p>
              <table>
                <thead><tr><th>Item and HS code</th><th>Rate</th><th>Value (MVR)</th><th className="num">Est. duty</th><th><span className="sr">Remove</span></th></tr></thead>
                <tbody>
                  {items.map((item) => (
                    <ItemRow key={item.id} index={index} item={item}
                      onChange={(change) => setItems(items.map((i) => (i.id === item.id ? { ...i, ...change } : i)))}
                      onRemove={() => setItems(items.filter((i) => i.id !== item.id))} />
                  ))}
                </tbody>
              </table>
              <div className="total">
                <div>
                  <span>Estimated duty (MVR)</span>
                  <strong>{counted.length ? range(total) : "–"}</strong>
                  {missing > 0 && <span>{missing} {missing === 1 ? "item is" : "items are"} not included: no value, code or percentage rate.</span>}
                </div>
                <button onClick={copy}>Copy list</button>
                {canDownload && <button onClick={download}>Download CSV</button>}
                <button onClick={() => { setCleared(items); setItems([]); setCopied(""); }}>Clear list</button>
                {copied && <p role="status">{copied}</p>}
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}

function App() {
  const [index, setIndex] = useState<Index | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}tariff.json`)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<TariffData>; })
      .then((data) => setIndex(buildIndex(data)))
      .catch(() => setFailed(true));
  }, []);
  return (
    <>
      <header><h1>Maldives tariff checker</h1><p>Find the HS code and import duty for the things you bring in.</p></header>
      <main>
        {index ? <Checker index={index} /> : failed ? (
          <p className="warning" role="alert">The tariff data did not load. <button onClick={() => location.reload()}>Try again</button></p>
        ) : <p role="status">Loading tariff data…</p>}
      </main>
      <footer>
        <p>
          Independent tool, not run by Maldives Customs Service. Estimates cover standard import duty only. They leave out
          other fees, preferential rates (such as SAFTA), permits and import bans.
        </p>
        <p>
          Rates: UNCTAD TRAINS via <a href="https://wits.worldbank.org/">World Bank WITS</a>. Descriptions: UN Statistics Division, HS 2022.
        </p>
      </footer>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
