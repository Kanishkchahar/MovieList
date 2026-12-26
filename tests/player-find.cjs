const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const playerSource = fs.readFileSync(path.join(__dirname, "../static/js/player.js"), "utf8");

function playerHarness() {
  const messages = [];
  const status = { textContent: "", dataset: {} };
  const frame = { contentWindow: { postMessage: (message, origin) => messages.push({ ...message, origin }) } };
  const autoStatus = { textContent: "" };
  const autoButton = { textContent: "" };
  const fallbackButton = { textContent: "", classList: { toggle() {} } };
  const elements = {
    "#watch-frame": frame,
    "#watch-find-status": status,
    "#btn-watch-auto": autoButton,
    "#btn-watch-fallback": fallbackButton,
    "#watch-auto-status": autoStatus,
  };
  const timers = new Map();
  let nextTimer = 0;
  const runTimer = () => {
    const [id, callback] = timers.entries().next().value;
    timers.delete(id);
    callback();
  };
  const context = vm.createContext({
    $: (selector) => elements[selector] || null,
    clearTimeout: (id) => timers.delete(id),
    setTimeout: (callback) => {
      timers.set(++nextTimer, callback);
      return nextTimer;
    },
  });
  vm.runInContext(playerSource, context);
  vm.runInContext('watchState.source = "vidrift"; watchState.vidriftOrigin = VIDRIFT_ORIGIN; watchState.find4k = true; watchState.audioPreference = "hi"; beginWatchFind();', context);
  return { context, messages, status, autoStatus, autoButton, timers, runTimer };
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
  assert.match(status.textContent, /Applying/);
  vm.runInContext('inspectVidriftOptions({ quality: "2160", audio: "hi-1" })', context);
  assert.match(status.textContent, /Found 4K \+ Hindi/);
});

test("checks another source when Hindi is absent from the current one", () => {
  const { context, messages, status, runTimer } = playerHarness();
  vm.runInContext(`inspectVidriftOptions({
    type: "vidrift:state", server: "a", source: "0",
    qualities: [{ value: "2160", label: "4K" }], audios: [],
    sources: [{ value: "0", label: "English" }, { value: "1", label: "Hindi" }],
    servers: [{ value: "a", label: "A" }]
  })`, context);
  runTimer();
  assert.equal(messages.at(-1).source, "1");
  vm.runInContext(`inspectVidriftOptions({
    type: "vidrift:state", server: "a", source: "1",
    qualities: [{ value: "2160", label: "4K" }], audios: [],
    sources: [{ value: "0", label: "English" }, { value: "1", label: "Hindi" }],
    servers: [{ value: "a", label: "A" }]
  })`, context);
  assert.equal(messages.at(-1).quality, "2160");
  vm.runInContext('inspectVidriftOptions({ quality: "2160" })', context);
  assert.match(status.textContent, /Found 4K \+ Hindi/);
});

test("reports that a combination is unavailable when no stream advertises it", () => {
  const { context, status, runTimer } = playerHarness();
  vm.runInContext(`inspectVidriftOptions({
    type: "vidrift:state", server: "a", source: "0",
    qualities: [{ value: "auto", label: "Auto" }], audios: [],
    sources: [{ value: "0", label: "English" }],
    servers: [{ value: "a", label: "A" }]
  })`, context);
  runTimer();
  assert.match(status.textContent, /No verified 4K \+ Hindi match/);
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
  vm.runInContext('inspectVidriftOptions({ quality: "4k" })', context);
  assert.match(status.textContent, /Found 4K \+ Hindi/);
});

test("waits for options on a newly selected server", () => {
  const { context, messages } = playerHarness();
  vm.runInContext(`inspectVidriftOptions({
    server: "a", source: "0", qualities: [{ value: "720" }], audios: [{ value: "en" }],
    servers: [{value: "a"}, {value: "b"}, {value: "c"}]
  })`, context);
  assert.equal(messages.at(-1).server, "b");
  vm.runInContext(`inspectVidriftOptions({
    server: "b", source: "0", qualities: [{value: "auto"}],
    servers: [{value: "a"}, {value: "b"}, {value: "c"}]
  })`, context);
  assert.equal(messages.length, 1);
  vm.runInContext(`inspectVidriftOptions({
    server: "b", source: "0", qualities: [{value: "2160"}], audios: [{value: "2", language: "hin-IN"}]
  })`, context);
  assert.equal(messages.at(-1).quality, "2160");
  assert.equal(messages.at(-1).audio, "2");
});

test("tries the next server after a rejected change", () => {
  const { context, messages } = playerHarness();
  vm.runInContext(`inspectVidriftOptions({
    server: "a", source: "0", qualities: [{ value: "720" }], audios: [{ value: "en" }],
    servers: [{value: "a"}, {value: "b"}, {value: "c"}]
  })`, context);
  assert.equal(messages.at(-1).server, "b");
  vm.runInContext('handleVidriftFindError({ field: "server", reason: "unavailable" })', context);
  assert.equal(messages.at(-1).server, "c");
});

test("keeps looking when an advertised quality cannot be applied", () => {
  const { context, messages, runTimer } = playerHarness();
  vm.runInContext(`inspectVidriftOptions({
    server: "a", source: "0", qualities: [{value: "4k"}], audios: [{value: "hi"}],
    servers: [{value: "a"}, {value: "b"}]
  })`, context);
  assert.equal(messages.at(-1).quality, "4k");
  runTimer();
  assert.equal(messages.at(-1).server, "b");
});

test("continues searching when playback starts after a click-required response", () => {
  const { context, messages, status, timers } = playerHarness();
  vm.runInContext(`inspectVidriftOptions({
    server: "a", source: "0", qualities: [{ value: "720" }], audios: [{ value: "en" }],
    servers: [{value: "a"}, {value: "b"}]
  })`, context);
  vm.runInContext('handleVidriftFindError({ field: "server", reason: "click-required" })', context);
  assert.match(status.textContent, /Press Play/);
  assert.equal(timers.size, 0);
  vm.runInContext('watchState.vidriftOrigin = VIDRIFT_ORIGINS[1]; resumeVidriftFind()', context);
  assert.deepEqual(messages.at(-1), { type: "vidrift:get-state", origin: "https://embed.vidrift.in" });
  assert.match(status.textContent, /Searching VidRift/);
});

test("language-only matching does not change the current video quality", () => {
  const { context, messages } = playerHarness();
  vm.runInContext(`watchState.find4k = false; beginWatchFind();
    inspectVidriftOptions({qualities: [{value: "2160p"}], audios: [{value: "hindi", label: "Hindi"}]})`, context);
  assert.equal(messages.at(-1).audio, "hindi");
  assert.equal(messages.at(-1).quality, undefined);
});

function autoHarness() {
  const harness = playerHarness();
  const attempts = [];
  harness.context.attempts = attempts;
  vm.runInContext(`
    cancelWatchFind();
    watchState.source = "cinelite";
    watchState.embedId = "1";
    setWatchSource = (source, options) => {
      attempts.push({source, remember: options.remember});
      watchState.source = source;
    };
  `, harness.context);
  return { ...harness, attempts };
}

test("starts with VidRift for preferences and tries each remaining source once", () => {
  const { context, runTimer, attempts, autoStatus } = autoHarness();
  vm.runInContext("toggleWatchAuto()", context);
  for (let i = 0; i < 6; i++) runTimer();
  assert.deepEqual(attempts.map(({ source }) => source), ["vidrift", "cinelite", "videasy", "vidy", "vidarium", "framextv"]);
  assert.ok(attempts.every(({ remember }) => !remember));
  assert.match(autoStatus.textContent, /No embed confirmed playback/);
});

test("ignores a seek and stops when playback advances", () => {
  const { context, autoStatus, autoButton, timers } = autoHarness();
  vm.runInContext(`
    watchState.find4k = false;
    watchState.audioPreference = "auto";
    toggleWatchAuto();
    observeWatchAutoPlayback({currentTime:0, duration:1200, isPlayback:true});
    observeWatchAutoPlayback({currentTime:600, duration:1200, isPlayback:true});
  `, context);
  assert.equal(autoButton.textContent, "Keep this source");
  vm.runInContext("observeWatchAutoPlayback({currentTime:605, duration:1200, isPlayback:true})", context);
  assert.match(autoStatus.textContent, /Playback confirmed on CineLite/);
  assert.equal(timers.size, 0);
});

test("stops searching other providers once preferences are confirmed", () => {
  const { context, attempts, status, timers } = autoHarness();
  vm.runInContext(`
    toggleWatchAuto();
    beginWatchFind();
    inspectVidriftOptions({
      quality: "2160", audio: "hi", qualities: [{value: "2160"}], audios: [{value: "hi"}]
    });
  `, context);
  assert.equal(attempts.length, 1);
  assert.match(status.textContent, /Found 4K \+ Hindi/);
  assert.equal(timers.size, 0);
});
