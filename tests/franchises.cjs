const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const list = { addEventListener(){} };
const select = {};
const filters = {};
const host = {querySelector(s){return s==="select"?select:s===".marvel-filters"?filters:list},querySelectorAll(){return []}};
const ctx={host, list,select,filters,assert,location:{pathname:"/franchises/marvel-television"},state:{items:[]},esc:s=>String(s)};
vm.createContext(ctx);
for(const f of ["marvel-releases","dc-releases","franchises"])vm.runInContext(fs.readFileSync("static/js/"+f+".js","utf8"),ctx);
vm.runInContext(`for (const path of ["/franchises/marvel-television", "/franchises/dc"]) {
location.pathname = path;
renderMarvelTelevisionTimeline(host);
for(const mode of [0,1,2,3]) {
 filters.onclick({target:{closest(){return {dataset:{period:String(mode)}}}}});
 const n = activeFranchiseEntries().filter(e => mode===0 || mode===1 && e.kind==="movie" || mode===2 && e.kind==="tv" || mode===3 && marvelUpcoming(e)).length;
 assert.equal((list.innerHTML.match(/data-marvel-poster="/g)||[]).length,n);
}
}
`,ctx);
console.log("Timeline and all four filters passed");
