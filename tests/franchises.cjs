const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const list = { addEventListener() {} };
const select = {};
const query = { value: "", addEventListener(_event, fn) { this.search = fn; } };
const continuity = { value: "" };
const tracking = { value: "" };
const count = {};
const filters = {};
const yearRange = {};
const settings = new Map();
const nodes = {
  "#timeline-year": select, "#timeline-query": query, "#timeline-continuity": continuity,
  "#timeline-tracking": tracking, "#timeline-count": count, "#btn-timeline-filters": {},
  "#btn-reset-timeline-filters": {},
  ".marvel-filters": filters, ".marvel-tv-timeline": list, "#franchise-start-year": yearRange,
};
const host = { querySelector(selector) { return nodes[selector]; }, querySelectorAll() { return []; } };
const context = {
  host, list, select, filters, query, count, yearRange, assert, document: {},
  localStorage: { getItem: key => settings.get(key), setItem: (key, value) => settings.set(key, value) },
  location: { pathname: "/franchises" }, state: { items: [], libraryLoaded: true },
  esc: value => String(value),
};
vm.createContext(context);
for (const file of ["marvel-releases", "dc-releases", "franchise-catalog", "franchises"]) {
  vm.runInContext(fs.readFileSync("static/js/" + file + ".js", "utf8"), context);
}

vm.runInContext(`
  assert.equal(franchiseStartYear, 2000);
  assert.equal(FRANCHISES.length, 17);
  assert.equal(new Set(FRANCHISES.map(item => item.slug)).size, FRANCHISES.length);
  for (const franchise of FRANCHISES) {
    location.pathname = "/franchises/" + franchise.slug;
    assert.equal(franchiseFromPath(), franchise);
    assert.ok(franchise.entries.length >= 5, franchise.name + " has release data");
    assert.ok(franchise.covers.length, franchise.name + " has cover artwork");
    assert.equal(new Set(franchise.entries.map(entry => entry.kind + ":" + entry.id + ":" + entry.title)).size, franchise.entries.length);
    renderFranchiseTimeline(host, franchise);
    assert.equal((list.innerHTML.match(/data-franchise-release="/g) || []).length,
      franchise.entries.filter(entry => !entry.year || entry.year >= 2000).length, franchise.name);
    yearRange.onchange({ target: { value: "0" } });
    for (const mode of [0, 1, 2, 3]) {
      filters.onclick({target:{closest(){return {dataset:{period:String(mode)}}}}});
      const expected = franchise.entries.filter(entry => mode === 0 || mode === 1 && entry.kind === "movie" ||
        mode === 2 && entry.kind === "tv" || mode === 3 && franchiseReleaseUpcoming(entry)).length;
      assert.equal((list.innerHTML.match(/data-franchise-release="/g) || []).length, expected, franchise.name);
    }
    filters.onclick({target:{closest(){return {dataset:{period:"0"}}}}});
    query.value = franchise.entries[0].title;
    query.search();
    assert.match(list.innerHTML, /data-franchise-release=/);
    assert.match(count.textContent, /0 of [1-9]/);
    query.value = "";
    yearRange.onchange({ target: { value: "2000" } });
  }
  const bond = FRANCHISES.find(item => item.slug === "james-bond");
  assert.equal(bond.entries.length, 25);
  assert.equal(bond.entries[0].title, "Dr. No");
  assert.equal(bond.entries.at(-1).title, "No Time to Die");
  const first = bond.entries[0];
  state.items = [{title: "Localized title", external_source: "tmdb_movie", external_id: String(first.id), status: "completed"}];
  assert.equal(franchiseProgress(first), "Watched");
  location.pathname = "/franchises/james-bond";
  renderFranchiseTimeline(host, bond);
  assert.doesNotMatch(list.innerHTML, /Dr\. No/);
  assert.match(franchiseCollectionCard(bond, 0), /6 releases/);
  assert.match(count.textContent, /0 of 6/);
  yearRange.onchange({ target: { value: "0" } });
  assert.match(list.innerHTML, /Dr\. No/);
  assert.match(count.textContent, /1 of 25/);
  assert.match(franchiseCollectionCard(bond, 0), /25 releases/);
  assert.equal(localStorage.getItem("ml_franchise_start_year"), "0");
  yearRange.onchange({ target: { value: "2020" } });
  assert.doesNotMatch(list.innerHTML, /Casino Royale/);
  assert.match(franchiseCollectionCard(bond, 0), /1 release/);
`, context);
console.log("All 17 timelines, release filters, and shared tracking passed");
