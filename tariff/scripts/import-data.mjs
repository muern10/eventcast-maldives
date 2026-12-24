// Rebuilds tariff/public/tariff.json from public sources.
//   node tariff/scripts/import-data.mjs [year]
// Rates: UNCTAD TRAINS through the World Bank WITS API (reporter 462 = Maldives, MFN).
// Descriptions: UN Statistics Division HS 2022 reference list.
import { writeFile } from "node:fs/promises";

const year = process.argv[2] ?? "2023";
const ratesUrl = `https://wits.worldbank.org/API/V1/SDMX/V21/datasource/TRN/reporter/462/partner/000/product/all/year/${year}/datatype/reported?format=JSON`;
const namesUrl = "https://comtradeapi.un.org/files/v1/app/reference/H6.json";

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  return JSON.parse((await response.text()).replace(/^\uFEFF/, ""));
}

const [rates, names] = await Promise.all([getJson(ratesUrl), getJson(namesUrl)]);

const text = new Map(names.results.map((r) => [r.id, r.text.replace(/^\S+ - /, "").trim()]));
const products = rates.structure.dimensions.series.find((d) => d.id === "PRODUCTCODE").values;
const attributes = rates.structure.attributes.observation;
const series = Object.entries(rates.dataSets[0].series);

// The product's place in the series key does not match the declared dimension
// order, so find the only key part that varies.
const parts = series.map(([key]) => key.split(":").map(Number));
const productPart = parts[0].findIndex((_, i) => new Set(parts.map((p) => p[i])).size === products.length);
if (productPart < 0) throw new Error("Could not find the product position in the series keys");

const items = series.map(([, { observations }], row) => {
  const code = products[parts[row][productPart]].id;
  const observation = Object.values(observations)[0];
  const attribute = (id) => {
    const i = attributes.findIndex((a) => a.id === id);
    const value = attributes[i].values[observation[i + 1]];
    if (!value) throw new Error(`${code}: no ${id}`);
    return Number(value.id);
  };
  // A few reported codes are older than the HS 2022 list; use their heading's text.
  const name = text.get(code) ?? text.get(code.slice(0, 4));
  if (!text.has(code)) console.log(`${code}: using the description of heading ${code.slice(0, 4)}`);
  if (!name) throw new Error(`${code}: no description`);
  const [average, min, max] = [observation[0], attribute("MIN_RATE"), attribute("MAX_RATE")];
  if (!(min <= average + 0.01 && average <= max + 0.01)) throw new Error(`${code}: ${average} outside ${min}-${max}`);
  // [code, description, lowest %, highest %, national lines, lines without a % rate]
  return [code, name, min, max, attribute("TOTALNOOFLINES"), attribute("NBR_NA_LINES")];
}).sort((a, b) => a[0].localeCompare(b[0]));

const groups = {};
for (const [code] of items) for (const id of [code.slice(0, 2), code.slice(0, 4)]) groups[id] = text.get(id) ?? "";

await writeFile(new URL("../public/tariff.json", import.meta.url), JSON.stringify({ year: Number(year), groups, items }) + "\n");
console.log(`${items.length} codes, ${Object.keys(groups).length} groups, ${items.filter((i) => i[2] !== i[3]).length} with a range, ${items.filter((i) => i[5]).length} with non-percentage lines`);
