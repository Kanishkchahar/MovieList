const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const playerSource = fs.readFileSync(path.join(__dirname, "../static/js/player.js"), "utf8");

function playerHarness() {
  const messages = [];
  const status = { textContent: "", dataset: {} };
  const frame = { contentWindow: { postMessage: (message) => messages.push(message) } };
  const context = vm.createContext({
    $: (selector) => ({ "#watch-frame": frame, "#watch-find-status": status }[selector] || null),
    clearTimeout: () => {},
    setTimeout: () => 1,
  });
  vm.runInContext(playerSource, context);
  vm.runInContext('watchState.source = "vidrift"; watchState.find4k = true; watchState.audioPreference = "hi"; beginWatchFind();', context);
  return { context, messages, status };
}

test("finds a 4K Hindi choice on the current stream", () => {
  const { context, messages, status } = playerHarness();
  vm.runInContext(`inspectVidriftOptions({
    type: "vidrift:state", server: "a", source: "0",
    qualities: [{ value: "2160", label: "2160p" }],
    audios: [{ value: "hi-1", label: "Hindi" }],
    sources: [{ value: "0", label: "Main" }], servers: [{ value: "a", label: "A" }]
  })`, context);
  assert.equal(messages.at(-1).quality, "2160");
  assert.equal(messages.at(-1).audio, "hi-1");
  assert.match(status.textContent, /Found 4K \+ Hindi/);
});

test("checks another source when Hindi is absent from the current one", () => {
  const { context, messages, status } = playerHarness();
  vm.runInContext(`inspectVidriftOptions({
    type: "vidrift:state", server: "a", source: "0",
    qualities: [{ value: "2160", label: "4K" }], audios: [],
    sources: [{ value: "0", label: "English" }, { value: "1", label: "Hindi" }],
    servers: [{ value: "a", label: "A" }]
  })`, context);
  assert.equal(messages.at(-1).source, "1");
  vm.runInContext(`inspectVidriftOptions({
    type: "vidrift:state", server: "a", source: "1",
    qualities: [{ value: "2160", label: "4K" }], audios: [],
    sources: [{ value: "0", label: "English" }, { value: "1", label: "Hindi" }],
    servers: [{ value: "a", label: "A" }]
  })`, context);
  assert.equal(messages.at(-1).quality, "2160");
  assert.match(status.textContent, /Found 4K \+ Hindi/);
});

test("reports that a combination is unavailable when no stream advertises it", () => {
  const { context, status } = playerHarness();
  vm.runInContext(`inspectVidriftOptions({
    type: "vidrift:state", server: "a", source: "0",
    qualities: [{ value: "auto", label: "Auto" }], audios: [],
    sources: [{ value: "0", label: "English" }],
    servers: [{ value: "a", label: "A" }]
  })`, context);
  assert.match(status.textContent, /No advertised 4K \+ Hindi match/);
  assert.equal(status.dataset.state, "missing");
});

test("recognizes a Hindi provider when its current quality includes 4K", () => {
  const { context, messages, status } = playerHarness();
  vm.runInContext(`inspectVidriftOptions({
    type: "vidrift:state", server: "hindi", source: "0",
    qualities: [{ value: "4k", label: "4K UHD" }], audios: [],
    sources: [{ value: "0", label: "Default" }],
    servers: [{ value: "hindi", label: "Hindi" }]
  })`, context);
  assert.equal(messages.at(-1).quality, "4k");
  assert.match(status.textContent, /Found 4K \+ Hindi/);
});
