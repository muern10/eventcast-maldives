import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliases } from "../tariff/src/aliases.ts";
import { buildIndex, csvCell, duty, officialUrl, rateText, readCode, search } from "../tariff/src/tariff.ts";

const index = buildIndex(JSON.parse(readFileSync(new URL("../tariff/public/tariff.json", import.meta.url), "utf8")));
const top = (query: string) => search(index, query, 1)[0]?.code;

test("codes are read with dots, spaces and national digits", () => {
  assert.equal(readCode("8517.13.00"), "85171300");
  assert.equal(readCode("HS 8517 13"), "851713");
  assert.equal(readCode("2 chairs"), null);
  assert.equal(top("8517.13.00"), "851713");
  assert.ok(search(index, "8703").every((t) => t.code.startsWith("8703")));
  assert.deepEqual(search(index, "999999"), []);
});

test("everyday words find the expected code", () => {
  for (const [query, code] of [
    ["laptop", "847130"], ["Mobile phones", "851713"], ["TV", "852872"], ["electric car", "870380"],
    ["car tyre", "401110"], ["cigarettes", "240220"], ["solar panels", "854143"], ["washing machine", "845011"],
    ["power bank", "850760"], ["umbrella", "660110"], ["sugar", "170199"], ["car", "870322"], ["plastic bags", "392321"], ["eggs", "040721"], ["wheat flour", "110100"],
    ["phone charger", "850440"], ["iPhone 15", "851713"], ["Dell laptop", "847130"], ["laptop Dell", "847130"],
  ]) assert.equal(top(query), code, query);
  for (const [query, heading] of [["rice", "1006"], ["basmati rice", "1006"], ["laptop bag", "4202"], ["car battery", "8507"]])
    assert.ok(top(query)?.startsWith(heading), `${query}: ${top(query)}`);
  assert.deepEqual(search(index, "zzqx"), []);
  assert.deepEqual(search(index, "   "), []);
});

test("every everyday word points at codes in the data", () => {
  for (const [term, codes] of Object.entries(aliases))
    for (const code of codes) assert.ok(index.list.some((t) => t.code.startsWith(code)), `${term}: ${code}`);
});

test("per-unit rates are never shown as duty free", () => {
  const cigarettes = index.byCode.get("240220")!;
  assert.equal(cigarettes.max, 0);
  assert.equal(rateText(cigarettes), "Special rate");
  assert.equal(duty(cigarettes, 1000), null);
});

test("duty uses the full rate range", () => {
  const cars = index.byCode.get("870323")!;
  assert.equal(rateText(cars), "35–200%");
  assert.deepEqual(duty(cars, 1000), { min: 350, max: 2000 });
  assert.deepEqual(duty(index.byCode.get("851713")!, 99.99), { min: 5, max: 5 });
  assert.equal(duty(cars, -1), null);
  assert.equal(duty(cars, NaN), null);
});

test("exports and links escape user text", () => {
  assert.equal(csvCell('=1+"a"'), `"'=1+""a"""`);
  assert.equal(csvCell(-5), '"-5"');
  assert.equal(csvCell("\t=1"), `"' =1"`);
  assert.ok(officialUrl("a&b c").endsWith("=a%26b%20c"));
});
