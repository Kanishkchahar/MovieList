const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const context = {assert};
vm.createContext(context);
vm.runInContext(fs.readFileSync('static/js/explore.js', 'utf8'), context);
vm.runInContext(`
const countries = new Map(Array.from({length: 30}, (_, i) => ['Country ' + i, i]));
assert.equal(topExploreFilterOptions(countries, 'all').length, 30);
assert.ok(topExploreFilterOptions(countries, 'Previously selected').includes('Previously selected'));
assert.deepEqual(topExploreFilterOptions(new Map([['Japan', 2], ['Canada', 1]]), 'all'), ['Canada', 'Japan']);
`, context);
console.log('Complete filter options and selection persistence passed');
