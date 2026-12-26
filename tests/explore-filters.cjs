const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const fields = new Map();
const state = { exploreCountry: "all", exploreLanguage: "all", exploreYear: "all", exploreSort: "popular" };
const context = {
  assert, state, URLSearchParams,
  $: (selector) => {
    if (!fields.has(selector)) {
      const field = {
        html: "",
        insertAdjacentHTML(_position, html) { this.html += html; },
        addEventListener() {},
      };
      fields.set(selector, field);
    }
    return fields.get(selector);
  },
  esc: String,
};
vm.createContext(context);
vm.runInContext(fs.readFileSync("static/js/explore.js", "utf8"), context);
vm.runInContext(`
  setupExploreFilters();
  assert.match($("#explore-country-filter").html, /value="IN">India</);
  assert.match($("#explore-language-filter").html, /value="hi">Hindi</);
  assert.match($("#explore-language-filter").html, /value="ta">Tamil</);
  assert.match($("#explore-language-filter").html, /value="tw">Twi</);
  assert.equal(($("#explore-language-filter").html.match(/>Akan</g) || []).length, 1);
  assert.match($("#explore-year-filter").html, /value="1980">1980</);

  assert.equal(exploreBrowsePage("show", 1), "/api/trending?type=show&page=1");
  state.exploreCountry = "IN";
  state.exploreLanguage = "hi";
  state.exploreYear = "2024";
  state.exploreSort = "year_asc";
  assert.equal(exploreBrowsePage("movie", 2), "/api/trending?country=IN&language=hi&year=2024&sort=year_asc&type=movie&page=2");
  const filters = exploreCatalogParams();
  assert.throws(() => requireExploreFilters({results: [{title: "Worldwide result"}]}, filters), /server didn’t apply/);
  assert.throws(() => requireExploreFilters({applied_filters: {...Object.fromEntries(filters), country: "US"}}, filters), /server didn’t apply/);
  assert.doesNotThrow(() => requireExploreFilters({applied_filters: Object.fromEntries(filters)}, filters));

  assert.equal(exploreSearchPage("film & TV", "movie", 2),
    "/api/search/online?country=IN&language=hi&year=2024&sort=year_asc&q=film+%26+TV&type=movie&page=2");

  const sorted = sortedExploreMatches([
    {item: {title: "Undated"}},
    {item: {title: "New", year: 2024}},
    {item: {title: "Old", year: 1999}},
  ], "year_asc");
  assert.deepEqual(sorted.map(({item}) => item.title), ["Old", "New", "Undated"]);
`, context);
console.log("Explore dropdown options, catalog pagination, title matching, and sorting passed");
