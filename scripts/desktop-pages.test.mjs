import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { build } from "esbuild";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const ok = (data) => ({ ok: true, data });
async function loadModule(path, mocks = {}) {
  const result = await build({
    entryPoints: [path], bundle: true, write: false, platform: "node",
    format: "cjs", jsx: "automatic", external: ["react", "react-dom", "electron", "electron-updater"],
    define: {
      "import.meta.url": JSON.stringify(new URL(`../${path}`, import.meta.url).href),
      __PROJECT_STATS__: JSON.stringify({ files: 42, lines: 12345 }),
    },
  });
  const module = { exports: {} };
  new Function("module", "exports", "require", result.outputFiles[0].text)(
    module, module.exports, (name) => Object.hasOwn(mocks, name) ? mocks[name] : require(name),
  );
  return module.exports;
}
const reference = await loadModule("src/main/reference-data.ts");
const pages = await loadModule("src/renderer/src/AccountPages.tsx");
const pageData = await loadModule("src/renderer/src/page-data.ts");
const infoblocks = await loadModule("src/renderer/src/infoblocks.ts");
const rawPages = await loadModule("src/renderer/src/RawResponsesPage.tsx");
const navigation = await loadModule("src/renderer/src/navigation.ts");
const schoolings = await loadModule("src/renderer/src/schoolings.ts");
const refreshInterval = await loadModule("src/renderer/src/refresh-interval.ts");
const reports = await loadModule("src/renderer/src/error-report.ts");
const reportPanel = await loadModule("src/renderer/src/ErrorReportPanel.tsx");
const app = await loadModule("src/renderer/src/App.tsx");
const usage = await loadModule("src/main/user-usage.ts");
const equipmentPages = await loadModule("src/renderer/src/EquipmentsPage.tsx");
const dashboardPages = await loadModule("src/renderer/src/DashboardPages.tsx");
const favoriteTools = await loadModule("src/renderer/src/favorites.tsx");

test("favorites validate saved targets, deduplicate and keep game versions distinct", () => {
  const page = { kind: "page", page: "vehicles" };
  const building = { kind: "building", id: 7, name: "Kazerne Noord", gameVersion: "brandweer" };
  const policeBuilding = { ...building, gameVersion: "politie" };
  assert.deepEqual(favoriteTools.parseFavorites(JSON.stringify([page, building, page, policeBuilding])),
    [page, building, policeBuilding]);
  assert.notEqual(favoriteTools.favoriteKey(building), favoriteTools.favoriteKey(policeBuilding));
  for (const invalid of [null, {}, [{ kind: "page", page: "missing" }], [{ ...building, id: -1 }],
    [{ ...building, id: 1.5 }], [{ ...building, gameVersion: "missing" }], [{ ...building, name: "" }]]) {
    assert.throws(() => favoriteTools.parseFavorites(JSON.stringify(invalid)), /favorieten zijn ongeldig/);
  }
  assert.throws(() => favoriteTools.parseFavorites("{"));
});

test("favorites survive reload, remove only their own target and preserve state when storage fails", async () => {
  const react = require("react");
  let state = [];
  let cursor = 0;
  const effects = [];
  const module = await loadModule("src/renderer/src/favorites.tsx", { react: {
    ...react,
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (value) => { state[index] = value; }];
    },
    useEffect(effect, deps) {
      const index = cursor++;
      if (!(index in state) || deps.some((value, i) => value !== state[index][i])) {
        state[index] = deps;
        effects.push(effect);
      }
    },
  } });
  const originalStorage = globalThis.localStorage;
  const values = new Map();
  let failRead = false;
  let failWrite = false;
  globalThis.localStorage = {
    getItem(key) { if (failRead) throw new Error("Lezen mislukt"); return values.get(key) ?? null; },
    setItem(key, value) { if (failWrite) throw new Error("Opslaan mislukt"); values.set(key, value); },
  };
  const hook = () => {
    cursor = 0;
    const result = module.useFavorites();
    effects.splice(0).forEach((effect) => effect());
    return result;
  };
  const page = { kind: "page", page: "vehicles" };
  const building = { kind: "building", id: 7, name: "Kazerne Noord", gameVersion: "brandweer" };
  try {
    hook();
    assert.equal(hook().ready, true);
    assert.equal(hook().enabled, true);
    assert.equal(hook().settingsReady, true);
    hook().toggle(page);
    hook().toggle(building);
    const savedFavorites = values.get("mks-favorites");
    hook().changeEnabled(false);
    assert.equal(hook().enabled, false);
    assert.equal(values.get("mks-favorites-enabled"), "false");
    assert.equal(values.get("mks-favorites"), savedFavorites);
    state = [];
    hook();
    assert.deepEqual(hook().favorites, [page, building]);
    assert.equal(hook().enabled, false);
    failWrite = true;
    hook().changeEnabled(true);
    assert.equal(hook().enabled, false);
    assert.match(hook().settingError, /Opslaan mislukt/);
    assert.equal(values.get("mks-favorites-enabled"), "false");
    failWrite = false;
    hook().changeEnabled(true);
    assert.equal(hook().enabled, true);
    assert.equal(hook().settingError, "");
    assert.deepEqual(hook().favorites, [page, building]);
    const third = { kind: "building", id: 7, name: "Politiebureau", gameVersion: "politie" };
    const fourth = { kind: "page", page: "progressdata" };
    hook().toggle(third);
    const fullSelection = values.get("mks-favorites");
    hook().toggle(fourth);
    assert.match(hook().error, /maximaal 3 favorieten/);
    assert.deepEqual(hook().favorites, [page, building, third]);
    assert.equal(values.get("mks-favorites"), fullSelection);
    state = [];
    hook();
    assert.deepEqual(hook().favorites, [page, building, third]);
    hook().toggle(third);
    hook().toggle(fourth);
    assert.deepEqual(hook().favorites, [page, building, fourth]);
    assert.equal(hook().error, "");
    hook().toggle(fourth);
    hook().toggle(page);
    assert.deepEqual(hook().favorites, [building]);
    const saved = values.get("mks-favorites");
    failWrite = true;
    hook().toggle(building);
    assert.match(hook().error, /Opslaan mislukt/);
    assert.deepEqual(hook().favorites, [building]);
    assert.equal(values.get("mks-favorites"), saved);
    failWrite = false;
    hook().toggle(building);
    assert.deepEqual(hook().favorites, []);
    assert.equal(hook().error, "");
    const fifth = { kind: "page", page: "about" };
    values.set("mks-favorites", JSON.stringify([page, building, third, fourth, fifth]));
    state = [];
    hook();
    assert.match(hook().error, /Je hebt 5 favorieten opgeslagen/);
    hook().toggle({ kind: "page", page: "settings" });
    assert.equal(hook().favorites.length, 5);
    hook().toggle(fifth);
    assert.match(hook().error, /Je hebt 4 favorieten opgeslagen/);
    hook().toggle(fourth);
    assert.deepEqual(hook().favorites, [page, building, third]);
    assert.equal(hook().error, "");
    values.set("mks-favorites-enabled", "invalid");
    state = [];
    hook();
    assert.match(hook().settingError, /favorieteninstelling is ongeldig/);
    hook().changeEnabled(false);
    assert.equal(hook().settingError, "");
    values.set("mks-favorites", "{}");
    state = [];
    hook();
    assert.match(hook().error, /opgeslagen favorieten zijn ongeldig/);
    failRead = true;
    state = [];
    hook();
    assert.match(hook().error, /Lezen mislukt/);
    assert.match(hook().settingError, /Lezen mislukt/);
  } finally {
    if (originalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalStorage;
  }
});

test("building favorite actions and controlled navigation open the requested inventory", async () => {
  const react = require("react");
  const buildingPages = await loadModule("src/renderer/src/DashboardPages.tsx", { react: {
    ...react, useState(initial) { return [initial, () => {}]; },
  } });
  let selectedBuildingId = null;
  const toggles = [];
  const props = {
    result: ok([
      { id: 7, caption: "Kazerne Noord", building_type: 0 },
      { caption: "Zonder ID", building_type: 0 },
    ]),
    vehiclesResult: ok([]), equipmentsResult: ok([]),
    favoriteBuildingIds: [7],
    onSelectBuilding(id) { selectedBuildingId = id; },
    onToggleFavorite(building) { toggles.push(building.id); },
  };
  const page = () => buildingPages.BuildingLocationsPage({ ...props, selectedBuildingId });
  const html = () => renderToStaticMarkup(page());
  const markup = html();
  assert.match(markup, /<th>Favoriet<\/th>/);
  assert.match(markup, /aria-label="Kazerne Noord uit favorieten verwijderen"[^>]*aria-pressed="true"/);
  assert.doesNotMatch(markup, /Zonder ID aan favorieten toevoegen/);
  const table = page().props.children.find((child) => child?.type?.name === "DataTable");
  table.props.rows[0].actions.props.onClick();
  assert.deepEqual(toggles, [7]);
  table.props.rows[0].onDetails();
  assert.equal(selectedBuildingId, 7);
  assert.equal(page().props.building.id, 7);
  page().props.onToggleFavorite();
  assert.deepEqual(toggles, [7, 7]);
  page().props.onBack();
  assert.equal(selectedBuildingId, null);
  selectedBuildingId = 999;
  assert.match(html(), /Dit gebouw is niet meer beschikbaar/);
});

test("compact capacity circles preserve counts, zero capacity and overflow warnings", () => {
  const render = (component, props) => renderToStaticMarkup(createElement(component, props));
  const normal = render(dashboardPages.CapacityCircle, { label: "Eigen", capacity: { total: 20, used: 5 } });
  assert.match(normal, /25%/);
  assert.match(normal, /Vrij: <b>15<\/b>/);
  assert.match(normal, /Totaal: <b>20<\/b>/);
  assert.match(normal, /aria-valuenow="5"/);
  const empty = render(dashboardPages.CapacityCircle, { label: "Team", capacity: { total: 0, used: 0 } });
  assert.match(empty, /Geen capaciteit/);
  assert.doesNotMatch(empty, /NaN|Infinity/);
  const overflow = render(dashboardPages.CapacityCircle, { label: "Eigen", capacity: { total: 10, used: 15 } });
  assert.match(overflow, /150%/);
  assert.match(overflow, /aria-valuenow="10"/);
  assert.match(overflow, /meer bezetting/);
  assert.match(overflow, /Vrij: <b>0<\/b>/);
});

test("vehicle usage shows visible status counts, bar proportions, unknowns and errors", () => {
  const renderUsage = (result) => renderToStaticMarkup(createElement(dashboardPages.VehicleUsagePage, { result }));
  const markup = renderUsage({ ok: true, data: [
    { vehicle_type: 1, fms_show: 2, fms_real: 7 }, { vehicle_type: 1, fms_show: 2 },
    { vehicle_type: 1, fms_show: 0 }, { vehicle_type: 1 }, { vehicle_type: 9999, fms_show: 42 },
  ] });
  assert.match(markup, /TS 8\/9/);
  assert.match(markup, /TS 8\/9: Status 0: 1, Ter Plaatse: 2, Status onbekend: 1/);
  assert.match(markup, /width:50%/);
  assert.match(markup, /width:25%/);
  assert.match(markup, /Onbekend voertuigtype 9999/);
  assert.match(markup, /Status 42: 1/);
  assert.doesNotMatch(markup, /Spraakaanvraag/);
  const allStatuses = renderUsage({ ok: true, data: [1, 2, 3, 4, 5, 6, 7, 9]
    .map((fms_show) => ({ vehicle_type: 1, fms_show })) });
  assert.match(allStatuses, /Uitgerukt: 1, Ter Plaatse: 1, Vervoer: 1, Beschikbaar: 1, Op Post: 1, Niet beschikbaar: 1, Spraakaanvraag: 1, Wachtend op transport: 1/);
  assert.match(renderUsage({ ok: true, data: [] }), /Geen voertuigen in bezit/);
  assert.match(renderUsage({ ok: false, error: "Verbindingsfout" }), /Verbindingsfout/);
  assert.match(renderUsage({ ok: true, data: [{ vehicle_type: 1, fms_show: "2" }] }), /fms_show/);
  assert.equal(navigation.pageAllowed("vehicleUsage", false, "stable", false, false), false);
  assert.equal(navigation.pageAllowed("vehicleUsage", true, "stable", false, false), true);
});

test("vehicle overview displays catalog services without a predefined presentation", () => {
  const markup = renderToStaticMarkup(createElement(dashboardPages.VehiclesPage, {
    result: { ok: true, data: [{ vehicle_type: 110 }, { vehicle_type: 144 }, { vehicle_type: 104 }] },
  }));
  assert.match(markup, /Militair \(1\)/);
  assert.match(markup, /DAT-KMAR/);
  assert.match(markup, /Incidentenbestrijding \(1\)/);
  assert.match(markup, /DB-ICB/);
  assert.match(markup, /Rijkswaterstaat \(1\)/);
  assert.match(markup, /Berger-K/);
});

test("vehicle status filters apply to the overview and remain selected in vehicle details", () => {
  let selectedType = null;
  let selection = { mode: "exclude", statuses: [] };
  const props = {
    result: { ok: true, data: [
      { id: 1, caption: "Wagen een", vehicle_type: 1, fms_show: 2 },
      { id: 2, caption: "Wagen twee", vehicle_type: 1, fms_show: 4 },
      { id: 3, caption: "Wagen drie", vehicle_type: 1 },
      { id: 4, caption: "Andere type", vehicle_type: 2, fms_show: 4 },
    ] },
    buildingsResult: { ok: true, data: [] }, gameVersion: "brandweer", onShowDetails() {}, onBack() {},
    buildingSelection: null, onBuildingSelectionChange() {},
    onSelectionChange(value) { selection = value; },
  };
  const page = () => {
    return dashboardPages.VehiclesSection({ ...props, selectedType, selection });
  };
  const html = () => renderToStaticMarkup(page());
  let child = page();
  assert.match(html(), /Je hebt 4 voertuigen in totaal/);
  child.props.statusFilter.onChange(4, false);
  let markup = html();
  assert.match(markup, /Je hebt 2 voertuigen met geselecteerde status/);
  assert.doesNotMatch(markup, /Details van AL/);
  selectedType = 1;
  child = page();
  assert.deepEqual(child.props.statusFilter.selection, { mode: "exclude", statuses: [4] });
  markup = html();
  assert.match(markup, /2 voertuigen van dit type met geselecteerde status/);
  assert.match(markup, /Wagen een/);
  assert.match(markup, /Wagen drie/);
  assert.doesNotMatch(markup, /Wagen twee/);
  assert.match(markup, /<th[^>]*>.*Status/);
  assert.match(markup, /Ter Plaatse/);
  assert.match(markup, /Status onbekend/);
  child.props.statusFilter.onChange(null, false);
  assert.doesNotMatch(html(), /Wagen drie/);
  child = page();
  child.props.statusFilter.onReset();
  assert.match(html(), /Wagen twee/);
  selectedType = null;
  assert.match(html(), /Je hebt 4 voertuigen in totaal/);
  selection = { mode: "include", statuses: [null] };
  selectedType = 1;
  assert.match(html(), /Wagen drie/);
  assert.doesNotMatch(html(), /Wagen een|Wagen twee/);
  child = page();
  child.props.statusFilter.onChange(4, true);
  assert.match(html(), /Wagen twee/);
  assert.doesNotMatch(html(), /Wagen een/);
});

test("vehicle status selections reject malformed storage and only include explicitly chosen statuses", () => {
  const selection = pageData.parseVehicleStatusSelection('{"mode":"include","statuses":[null,2,2]}');
  assert.deepEqual(selection, { mode: "include", statuses: [null, 2] });
  assert.equal(pageData.vehicleStatusIncluded(selection, null), true);
  assert.equal(pageData.vehicleStatusIncluded(selection, 4), false);
  assert.equal(pageData.vehicleStatusIncluded({ mode: "exclude", statuses: [2] }, 4), true);
  for (const raw of ["{", "{}", '{"mode":"include","statuses":[-1]}', '{"mode":"exclude","statuses":["2"]}']) {
    assert.throws(() => pageData.parseVehicleStatusSelection(raw));
  }
});

test("vehicle building filters combine with statuses and preserve missing and unresolved locations", () => {
  let buildingSelection = null;
  let selection = { mode: "exclude", statuses: [] };
  let selectedType = null;
  const props = {
    result: ok([
      { id: 1, caption: "Noord beschikbaar", vehicle_type: 1, building_id: 7, fms_show: 4 },
      { id: 2, caption: "Zuid beschikbaar", vehicle_type: 1, building_id: 8, fms_show: 4 },
      { id: 3, caption: "Noord uitgerukt", vehicle_type: 1, building_id: 7, fms_show: 1 },
      { id: 4, caption: "Zonder locatie", vehicle_type: 1, fms_show: 4 },
      { id: 5, caption: "Onopgeloste locatie", vehicle_type: 1, building_id: 999, fms_show: 4 },
    ]),
    buildingsResult: ok([
      { id: 7, caption: "Kazerne Noord", building_type: 0 },
      { id: 8, caption: "Kazerne Zuid", building_type: 0 },
    ]),
    gameVersion: "brandweer", onShowDetails() {}, onBack() {},
    onSelectionChange(value) { selection = value; },
    onBuildingSelectionChange(value) { buildingSelection = value; },
  };
  const page = () => dashboardPages.VehiclesSection({ ...props, selection, buildingSelection, selectedType });
  const html = () => renderToStaticMarkup(page());
  let child = page();
  assert.deepEqual(child.props.buildingFilter.options.map((option) => option.name),
    ["Gebouw 999 (naam onbekend)", "Kazerne Noord", "Kazerne Zuid", "Standplaats onbekend"]);
  child.props.buildingFilter.onChange([7, null]);
  assert.match(html(), /3 voertuigen op geselecteerde standplaatsen/);
  child = page();
  child.props.statusFilter.onChange(1, false);
  assert.match(html(), /2 voertuigen met geselecteerde status op geselecteerde standplaatsen/);
  selectedType = 1;
  let markup = html();
  assert.match(markup, /Noord beschikbaar/);
  assert.match(markup, /Zonder locatie/);
  assert.doesNotMatch(markup, /Zuid beschikbaar|Noord uitgerukt|Onopgeloste locatie/);
  page().props.statusFilter.onReset();
  assert.match(html(), /Noord uitgerukt/);
  page().props.buildingFilter.onChange([]);
  assert.match(html(), /0 voertuigen van dit type/);
  page().props.buildingFilter.onChange([999]);
  assert.match(html(), /Onopgeloste locatie/);
  assert.doesNotMatch(html(), /Noord beschikbaar/);
  page().props.buildingFilter.onChange(null);
  assert.match(html(), /Zuid beschikbaar/);
  selectedType = null;
  props.buildingsResult = { ok: false, error: "Gebouwen offline" };
  buildingSelection = [12345];
  child = page();
  assert.ok(child.props.buildingFilter.options.some((option) => option.id === 12345));
  markup = html();
  assert.match(markup, /Gebouwlocaties konden niet worden geladen: Gebouwen offline/);
  assert.match(markup, /0 voertuigen op geselecteerde standplaatsen/);
});

test("standplaats groups use catalog building types and retain small, unknown and unresolved buildings", () => {
  const child = dashboardPages.VehiclesSection({
    result: { ok: true, data: [
      { id: 11, vehicle_type: 1, building_id: 999 },
      { id: 12, vehicle_type: 1 },
    ] },
    buildingsResult: { ok: true, data: [
      { id: 1, caption: "Kazerne Noord", building_type: 0 },
      { id: 2, caption: "Kazerne Zuid", building_type: 0 },
      { id: 3, caption: "Bureau", building_type: 5 },
      { id: 4, caption: "Kleine kazerne", building_type: 0, small_building: true },
      { id: 5, caption: "Nieuw gebouw", building_type: 12345 },
    ] },
    selectedType: null, gameVersion: "brandweer",
    selection: { mode: "exclude", statuses: [] }, buildingSelection: [888],
    onSelectionChange() {}, onBuildingSelectionChange() {}, onShowDetails() {}, onBack() {},
  });
  const types = new Map(child.props.buildingFilter.options.map((option) => [option.id, option.typeName]));
  assert.equal(types.get(1), "Brandweer, Kazerne");
  assert.equal(types.get(2), types.get(1));
  assert.equal(types.get(3), "Politie, Opkomstbureau");
  assert.equal(types.get(4), "Brandweer, Kazerne (Klein)");
  assert.equal(types.get(5), "Onbekend gebouwtype 12345");
  for (const id of [999, 888, null]) assert.equal(types.get(id), "Gebouwtype onbekend");
  const markup = renderToStaticMarkup(child);
  assert.equal((markup.match(/<details class="vehicle-building-type">/g) ?? []).length, 5);
  assert.match(markup, /<summary>Brandweer, Kazerne <span>\(2\)<\/span><\/summary>/);
  assert.match(markup, /<summary>Gebouwtype onbekend <span>\(3\)<\/span><\/summary>/);
});

test("stored building selections distinguish all, none and unknown and reject malformed values", () => {
  assert.equal(pageData.parseVehicleBuildingSelection("null"), null);
  assert.deepEqual(pageData.parseVehicleBuildingSelection("[]"), []);
  const selection = pageData.parseVehicleBuildingSelection("[7,null,7]");
  assert.deepEqual(selection, [7, null]);
  assert.equal(pageData.vehicleBuildingIncluded(selection, undefined), true);
  assert.equal(pageData.vehicleBuildingIncluded(selection, 8), false);
  assert.equal(pageData.vehicleBuildingIncluded(null, 8), true);
  for (const raw of ["{", "{}", '"7"', '["7"]', "[-1]", "[1.5]", "[false]"]) {
    assert.throws(() => pageData.parseVehicleBuildingSelection(raw));
  }
});

test("vehicle views bundle filters in one dialog with active groups and visible storage errors", () => {
  const props = {
    result: { ok: true, data: [{ id: 1, caption: "Noord", vehicle_type: 1, building_id: 7, fms_show: 4 }] },
    buildingsResult: { ok: true, data: [{ id: 7, caption: "Kazerne Noord", building_type: 0 }] },
    gameVersion: "brandweer",
    selection: { mode: "exclude", statuses: [1] },
    buildingSelection: [7],
    filterError: "Opslaan mislukt",
    onSelectionChange() {}, onBuildingSelectionChange() {}, onShowDetails() {}, onBack() {},
  };
  for (const selectedType of [null, 1]) {
    const markup = renderToStaticMarkup(dashboardPages.VehiclesSection({ ...props, selectedType }));
    assert.match(markup, /aria-label="Instellingen voor voertuigen \(2 actief\)" aria-haspopup="dialog"><svg/);
    assert.match(markup, /class="settings-active-count"[^>]*>2<\/span>/);
    assert.equal((markup.match(/<dialog /g) ?? []).length, 1);
    assert.match(markup, /<dialog [^>]*aria-labelledby="vehicle-filters-title"/);
    assert.equal((markup.match(/<details class="vehicle-filter-group" name="vehicle-filters">/g) ?? []).length, 2);
    assert.match(markup, /Status<span class="vehicle-filter-badge">Aangepast/);
    assert.match(markup, /Standplaats<span class="vehicle-filter-badge">Aangepast/);
    assert.equal((markup.match(/1 van 1 geselecteerd/g) ?? []).length, 2);
    assert.match(markup, /<dialog [\s\S]*role="alert">Opslaan mislukt<\/div>[\s\S]*<\/dialog>/);
    assert.doesNotMatch(markup, /vehicle-status-filter/);
  }
  const markup = renderToStaticMarkup(dashboardPages.VehiclesSection({
    ...props, selectedType: null, selection: { mode: "exclude", statuses: [] }, buildingSelection: [],
  }));
  assert.match(markup, /Alle statussen/);
  assert.match(markup, /0 van 1 geselecteerd/);
});

test("vehicle usage settings filter both chart views and survive reload", async () => {
  const react = require("react");
  let state = [];
  let cursor = 0;
  let effects = [];
  const mockReact = {
    ...react,
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (value) => { state[index] = value; }];
    },
    useEffect(effect) {
      const index = cursor++;
      if (!(index in state)) { state[index] = true; effects.push(effect); }
    },
  };
  const pages = await loadModule("src/renderer/src/DashboardPages.tsx", { react: mockReact });
  const previousStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const result = { ok: true, data: [
    { vehicle_type: 1, fms_show: 2 }, { vehicle_type: 1, fms_show: 0 },
    { vehicle_type: 9999, fms_show: null },
  ] };
  const selections = [];
  const find = (element, predicate) => {
    if (!element || typeof element !== "object") return undefined;
    if (predicate(element)) return element;
    return react.Children.toArray(element.props?.children).map((child) => find(child, predicate)).find(Boolean);
  };
  const page = () => {
    cursor = 0;
    const element = pages.VehicleUsagePage({ result, onSelectStatus: (type, status) => selections.push([type, status]) });
    const pending = effects;
    effects = [];
    pending.forEach((effect) => effect());
    return element;
  };
  const html = () => renderToStaticMarkup(page());
  const open = () => find(page(), (element) => element.type?.name === "SettingsButton").props.onClick();
  const toggle = (label, checked) => {
    const modal = find(page(), (element) => element.type?.name === "VehicleUsageSettingsModal");
    const rendered = modal.type(modal.props);
    const container = find(rendered, (element) => element.type === "label" &&
      react.Children.toArray(element.props.children)[0]?.props.children === label);
    find(container, (element) => element.type === "input").props.onChange({ target: { checked } });
  };
  try {
    html();
    find(page(), (element) => element.type === "button" && element.props.className === "vehicle-usage-segment" &&
      element.props["aria-label"] === "TS 8/9: Ter Plaatse: 1").props.onClick();
    assert.deepEqual(selections.pop(), [1, 2]);
    find(page(), (element) => element.props?.children === "Compact").props.onClick();
    const unknownSegment = find(page(), (element) => element.type === "circle" &&
      element.props["aria-label"] === "Onbekend voertuigtype 9999: Status onbekend: 1");
    let prevented = false;
    unknownSegment.props.onKeyDown({ key: " ", preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
    assert.deepEqual(selections.pop(), [9999, null]);
    open();
    const settingsMarkup = html();
    assert.match(settingsMarkup, /<dialog [^>]*aria-labelledby="vehicle-usage-settings-title"/);
    assert.equal((settingsMarkup.match(/<details class="vehicle-filter-group" name="vehicle-filters">/g) ?? []).length, 3);
    toggle("Ter Plaatse", false);
    let markup = html();
    assert.match(markup, /<circle/);
    assert.match(markup, /TS 8\/9: Status 0: 1/);
    assert.match(markup, /1 van 2 voertuigen/);
    assert.doesNotMatch(markup, /TS 8\/9: Status 0: 1, Ter Plaatse/);
    toggle("Brandweer", false);
    assert.doesNotMatch(html(), /TS 8\/9: Status/);
    toggle("Brandweer", true);
    toggle("TS 8/9", false);
    assert.doesNotMatch(html(), /TS 8\/9: Status/);
    toggle("TS 8/9", true);
    toggle("Status onbekend", false);
    assert.doesNotMatch(html(), /Onbekend voertuigtype 9999: Status/);
    state = [];
    html();
    markup = html();
    assert.match(markup, /<circle/);
    assert.match(markup, /TS 8\/9: Status 0: 1/);
    assert.doesNotMatch(markup, /Onbekend voertuigtype 9999: Status/);
    open();
    const resetDefaults = () => {
      const modal = find(page(), (element) => element.type?.name === "VehicleUsageSettingsModal");
      modal.type(modal.props).props.onReset();
    };
    const savedSettings = values.get("mks-vehicle-usage-settings");
    const write = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = () => { throw new Error("Reset opslaan mislukt"); };
    resetDefaults();
    assert.equal(values.get("mks-vehicle-usage-settings"), savedSettings);
    assert.match(html(), /Reset opslaan mislukt/);
    assert.match(html(), /<circle/);
    globalThis.localStorage.setItem = write;
    resetDefaults();
    assert.deepEqual(JSON.parse(values.get("mks-vehicle-usage-settings")),
      { compact: false, hiddenTypes: [], hiddenStatuses: [], hiddenCategories: [] });
    assert.match(html(), /TS 8\/9: Status 0: 1, Ter Plaatse: 1/);
    assert.match(html(), /Onbekend voertuigtype 9999: Status onbekend: 1/);
    assert.doesNotMatch(html(), /<circle/);
    state = [];
    html();
    assert.match(html(), /vehicle-usage-track/);
    find(page(), (element) => element.props?.children === "Normaal").props.onClick();
    assert.match(html(), /vehicle-usage-track/);
    values.set("mks-vehicle-usage-settings", '{"compact":"invalid"}');
    state = [];
    html();
    assert.match(html(), /opgeslagen instellingen voor voertuiggebruik zijn ongeldig/);
    state.length = 5;
    open();
    globalThis.localStorage.setItem = () => { throw new Error("Opslaan mislukt"); };
    toggle("Brandweer", false);
    markup = html();
    assert.match(markup, /Opslaan mislukt/);
    assert.match(markup, /TS 8\/9: Status 0: 1, Ter Plaatse: 1/);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});

test("progress diagram settings persist and filter both views independently", async () => {
  const actualReact = require("react");
  let state = [];
  let cursor = 0;
  let effects = [];
  const mockReact = {
    ...actualReact,
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
      return [state[index], (value) => { state[index] = value; }];
    },
    useEffect(effect) {
      const index = cursor++;
      if (!(index in state)) {
        state[index] = true;
        effects.push(effect);
      }
    },
  };
  const progress = await loadModule("src/renderer/src/DashboardPages.tsx", { react: mockReact });
  const previousStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const data = { buildings: { ok: true, data: [] }, allianceBuildings: { ok: true, data: [] } };
  const find = (element, predicate) => {
    if (!element || typeof element !== "object") return undefined;
    if (predicate(element)) return element;
    return actualReact.Children.toArray(element.props?.children)
      .map((child) => find(child, predicate)).find(Boolean);
  };
  const page = () => {
    cursor = 0;
    const result = progress.ProgressPage({ data });
    const pending = effects;
    effects = [];
    pending.forEach((effect) => effect());
    return result;
  };
  const html = () => renderToStaticMarkup(page());
  const click = (element) => element.props.onClick();
  const settings = () => {
    const modal = find(page(), (element) => element.type?.name === "ProgressSettingsModal");
    return modal.type(modal.props);
  };
  const toggle = (label, checked) => {
    const container = find(settings(), (element) =>
      element.type === "label" && actualReact.Children.toArray(element.props.children)[0]?.props.children === label);
    const input = find(container, (element) => element.type === "input");
    input.props.onChange({ target: { checked } });
  };
  try {
    let markup = html();
    assert.match(markup, /<h2>Ziekenhuisbedden<\/h2>/);
    assert.match(markup, /<h2>Cellen<\/h2>/);
    assert.match(markup, /<h2>Scholen<\/h2>/);
    click(find(page(), (element) => element.props?.label === "Instellingen voor Progressdata"));
    const settingsMarkup = html();
    assert.match(settingsMarkup, /<dialog [^>]*aria-labelledby="progress-settings-title"/);
    assert.equal((settingsMarkup.match(/<details class="vehicle-filter-group" name="vehicle-filters">/g) ?? []).length, 3);
    const hideEmptyControl = find(settings(), (element) => element.type === "label" &&
      actualReact.Children.toArray(element.props.children)[0]?.props.children === "Lege diagrammen verbergen");
    assert.equal(find(hideEmptyControl, (element) => element.type === "input").props.checked, false);
    toggle("Ziekenhuisbedden", false);
    toggle("Cellen", false);
    toggle("Eigen", false);
    markup = html();
    assert.doesNotMatch(markup, /<h2>Ziekenhuisbedden<\/h2>|<h2>Cellen<\/h2>/);
    assert.match(markup, /<h2>Scholen<\/h2>/);
    assert.doesNotMatch(markup, /aria-label="Eigen:/);
    assert.match(markup, /aria-label="Team:/);
    toggle("Eigen", true);
    toggle("Team", false);
    markup = html();
    assert.match(markup, /aria-label="Eigen:/);
    assert.doesNotMatch(markup, /aria-label="Team:/);
    toggle("Eigen", false);
    assert.doesNotMatch(html(), /<h2>Scholen<\/h2>/);
    toggle("Team", true);
    click(find(page(), (element) => element.props?.children === "Compact"));
    markup = html();
    assert.doesNotMatch(markup, /<h3>Ziekenhuisbedden<\/h3>|<h3>Cellen<\/h3>|aria-label="Eigen:/);
    assert.match(markup, /aria-label="Team:/);
    toggle("Eigen", true);
    toggle("Team", false);
    markup = html();
    assert.match(markup, /aria-label="Eigen:/);
    assert.doesNotMatch(markup, /aria-label="Team:/);
    toggle("Eigen", false);
    assert.doesNotMatch(html(), /class="data-panel compact-capacity-panel"/);
    assert.deepEqual(JSON.parse(values.get("mks-progress-includes")),
      { beds: false, cells: false, ownSchools: false, teamSchools: false, hideEmpty: false });
    state = [];
    html();
    markup = html();
    assert.doesNotMatch(markup, /class="data-panel compact-capacity-panel"/);
    values.set("mks-progress-view", "normal");
    values.set("mks-progress-includes", JSON.stringify({ beds: true, cells: true, ownSchools: true, teamSchools: true }));
    data.buildings.data = [{ building_type: 2 }, { building_type: 5, prisoner_count: 1 }];
    data.allianceBuildings.data = [{ building_type: 4 }];
    state = [];
    html();
    assert.match(html(), /<h2>Politie, Academie<\/h2>/);
    click(find(page(), (element) => element.props?.label === "Instellingen voor Progressdata"));
    assert.equal(find(find(settings(), (element) => element.type === "label" &&
      actualReact.Children.toArray(element.props.children)[0]?.props.children === "Lege diagrammen verbergen"),
    (element) => element.type === "input").props.checked, false);
    toggle("Lege diagrammen verbergen", true);
    markup = html();
    assert.match(markup, /<h2>Ziekenhuisbedden<\/h2>/);
    assert.match(markup, /<h2>Cellen<\/h2>/);
    assert.match(markup, /meer bezetting/);
    assert.match(markup, /<h2>Brandweer, Academie<\/h2>/);
    assert.doesNotMatch(markup, /<h2>Politie, Academie<\/h2>/);
    assert.match(markup, /aria-label="Eigen: 1 in gebruik van 0"/);
    assert.match(markup, /aria-label="Team: 0 in gebruik van 1"/);
    assert.doesNotMatch(markup, /aria-label="(?:Eigen|Team): 0 in gebruik van 0"/);
    click(find(page(), (element) => element.props?.children === "Compact"));
    markup = html();
    assert.match(markup, /<h3>Ziekenhuisbedden<\/h3>/);
    assert.match(markup, /<h3>Brandweer, Academie<\/h3>/);
    assert.doesNotMatch(markup, /<h3>Politie, Academie<\/h3>|aria-label="(?:Eigen|Team): 0 in gebruik van 0"/);
    state = [];
    html();
    assert.doesNotMatch(html(), /<h3>Politie, Academie<\/h3>/);
    data.buildings.data = [];
    data.allianceBuildings.data = [];
    assert.match(html(), /Geen diagrammen om weer te geven/);
    assert.doesNotMatch(html(), /class="data-panel compact-capacity-panel"/);
    click(find(page(), (element) => element.props?.label === "Instellingen voor Progressdata"));
    toggle("Lege diagrammen verbergen", false);
    assert.match(html(), /<h3>Politie, Academie<\/h3>/);
    toggle("Lege diagrammen verbergen", true);
    data.allianceBuildings = { ok: false, error: "Team niet beschikbaar" };
    assert.match(html(), /Teamgebouwen: Team niet beschikbaar/);
    data.allianceBuildings = { ok: true, data: [] };
    const beforeReset = new Map(values);
    const write = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = (key, value) => {
      if (key === "mks-progress-view") throw new Error("Weergave resetten mislukt");
      write(key, value);
    };
    settings().props.onReset();
    assert.deepEqual(values, beforeReset);
    assert.match(html(), /Weergave resetten mislukt/);
    assert.match(html(), /Geen diagrammen om weer te geven/);
    globalThis.localStorage.setItem = write;
    settings().props.onReset();
    assert.equal(values.get("mks-progress-view"), "normal");
    assert.deepEqual(JSON.parse(values.get("mks-progress-includes")),
      { beds: true, cells: true, ownSchools: true, teamSchools: true, hideEmpty: false });
    assert.match(html(), /<h2>Ziekenhuisbedden<\/h2>/);
    assert.match(html(), /<h2>Politie, Academie<\/h2>/);
    state = [];
    html();
    assert.match(html(), /<h2>Cellen<\/h2>/);
    click(find(page(), (element) => element.props?.children === "Compact"));
    values.set("mks-progress-includes", JSON.stringify({
      beds: true, cells: true, ownSchools: true, teamSchools: true, hideEmpty: "invalid",
    }));
    state = [];
    html();
    assert.match(html(), /opgeslagen diagraminstellingen zijn ongeldig/);
    values.set("mks-progress-includes", '{"beds":"invalid"}');
    state = [];
    html();
    assert.match(html(), /opgeslagen diagraminstellingen zijn ongeldig/);
    click(find(page(), (element) => element.props?.label === "Instellingen voor Progressdata"));
    globalThis.localStorage.setItem = () => { throw new Error("Opslaan mislukt"); };
    toggle("Cellen", false);
    assert.match(html(), /Opslaan mislukt/);
    assert.match(html(), /<h3>Cellen<\/h3>/);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});
const equipmentModel = await loadModule("src/renderer/src/dashboard-model.ts");
const stats = await loadModule("scripts/project-stats.ts");
const reportInput = (data = null) => ({
  data, appInfo: { version: "2026.1031.1400", channel: "stable" },
  lastUpdated: null, updateStatus: { state: "idle" }, now: new Date("2026-10-31T12:00:00Z"),
});
const render = (component, props) => renderToStaticMarkup(createElement(component, props));

test("the navigation starts expanded and has an accessible collapse control", () => {
  const html = render(app.default, {});
  assert.match(html, /<aside id="sidebar" class="sidebar"/);
  assert.match(html, /aria-controls="sidebar" aria-pressed="false" aria-label="Compact menu" title="Menu inklappen"[^>]*><svg[^>]*aria-hidden="true"/);
  assert.match(html, /title="Overzicht"[^>]*><span class="nav-icon" aria-hidden="true">O<\/span><span class="nav-label">Overzicht<\/span>/);
});

test("the refresh countdown retains its description and displays the time", () => {
  const html = render(app.RefreshCountdown, { lastUpdated: new Date(), minutes: 5 });
  assert.match(html, /title="Vernieuwen over \d+:\d{2}"/);
  assert.match(html, /<span class="countdown-label">Vernieuwen over <\/span>05:00/);
});

test("session notices distinguish rejected credentials from connection failures and successful authentication", () => {
  const resources = [
    "vehicles", "equipments", "buildings", "allianceBuildings", "credits", "allianceInfo",
    "schoolings", "allianceSchoolings", "pointsOfInterest", "missions", "allianceEvents",
  ];
  const data = Object.fromEntries(resources.map((key) => [key, { ok: false, error: "Verbindingsfout" }]));
  data.missions = ok([]);
  assert.equal(pageData.dashboardSessionStatus(data), "unverified");
  const unverified = render(app.SavedSessionNotice, { status: pageData.dashboardSessionStatus(data) });
  assert.match(unverified, /kon niet worden gecontroleerd/);
  assert.match(unverified, /internetverbinding/);
  assert.doesNotMatch(unverified, /verlopen|Vul alleen iets in/);
  data.missions = { ok: false, error: "Redirect", errorCode: "session-invalid" };
  assert.equal(pageData.dashboardSessionStatus(data), "unverified");
  data.credits = { ok: false, error: "Sessie geweigerd", errorCode: "session-invalid" };
  assert.equal(pageData.dashboardSessionStatus(data), "invalid");
  const invalid = render(app.SavedSessionNotice, { status: pageData.dashboardSessionStatus(data) });
  assert.match(invalid, /role="alert"/);
  assert.match(invalid, /SessionID is verlopen of ongeldig/);
  assert.match(invalid, /Log opnieuw in bij Meldkamerspel/);
  assert.match(invalid, /plak je nieuwe SessionID hieronder/);
  assert.doesNotMatch(invalid, /Vul alleen iets in/);
  data.vehicles = ok([]);
  assert.equal(pageData.dashboardSessionStatus(data), "valid");
  assert.match(render(app.SavedSessionNotice, { status: "valid" }), /Vul alleen iets in/);
  data.credits = ok({ user_id: 1 });
  assert.equal(pageData.dashboardSessionStatus(data), "valid");
});

test("project statistics include application data and exclude other JSON, dependencies, outputs and blank lines", async () => {
  const folder = await mkdtemp(join(tmpdir(), "mks-stats-test-"));
  const { mkdir, writeFile } = await import("node:fs/promises");
  try {
    for (const directory of ["src", "scripts", "install", "build", "node_modules", "out"]) {
      await mkdir(join(folder, directory));
    }
    await writeFile(join(folder, "src", "example.ts"), "const value = 1;\r\n\r\n// comment\r\n");
    await writeFile(join(folder, "src", "data.json"), "{}");
    await mkdir(join(folder, "src", "renderer", "src", "data"), { recursive: true });
    await writeFile(join(folder, "src", "renderer", "src", "data", "vehicles.json"), "{\n\n  \"id\": 1\n}\n");
    await writeFile(join(folder, "scripts", "test.mjs"), "test();\n");
    await writeFile(join(folder, "node_modules", "dependency.js"), "excluded();");
    await writeFile(join(folder, "out", "output.js"), "excluded();");
    await writeFile(join(folder, "README.md"), "# Excluded");
    assert.deepEqual(stats.projectStats(folder), { files: 3, lines: 6 });
    const html = render(app.AboutPage, { appInfo: { version: "0.1.0", channel: "stable" } });
    assert.match(html, /42 broncodebestanden/);
    assert.match(html, /12\.345 niet-lege regels broncode/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("vehicle details use the same back button text as equipment for populated and empty types", () => {
  for (const vehicles of [[], [{ id: 1, vehicle_type: 0 }]]) {
    const html = render(dashboardPages.VehicleDetailsPage, {
      result: ok(vehicles), buildingsResult: ok([]), vehicleTypeId: 0, onBack() {},
    });
    assert.match(html, /<button class="back-button">Terug naar overzicht<\/button>/);
  }
});

const equipmentItem = (id, fields = {}) => ({
  id, building_id: 7, vehicle_id: null, assigned_vehicle_id: null,
  equipment_type: "bomb_disposal_robot", size: 20, caption: "Robot", ...fields,
});

test("equipment overview counts types and size, resolves names and keeps both vehicle links distinct", () => {
  const props = {
    result: ok([equipmentItem(43), equipmentItem(86, { vehicle_id: 10, assigned_vehicle_id: 11 })]),
    buildingsResult: ok([{ id: 7, caption: "Opslaglocatie", building_type: 0 }]),
    vehiclesResult: ok([{ id: 10, caption: "Transportvoertuig", vehicle_type: 0 },
      { id: 11, caption: "Toegewezen voertuig", vehicle_type: 0 }]),
  };
  const html = render(equipmentPages.EquipmentsPage, props);
  assert.match(html, /2 equipmentitems in totaal/);
  assert.match(html, /RC-Explosievenrobot/);
  assert.match(html, /<td>2<\/td><td>1<\/td><td>1<\/td><td>40<\/td>/);
  assert.match(html, /Militair \(2\)/);
  assert.doesNotMatch(html, /Equipmentitems/);
  const details = render(equipmentPages.EquipmentsPage, { ...props, selectedType: "bomb_disposal_robot" });
  assert.match(details, /Opslaglocatie/);
  assert.match(details, /Transportvoertuig/);
  assert.match(details, /Niet gekoppeld/);
  assert.equal(navigation.pageAllowed("equipments", false, "stable", false, false), false);
  assert.equal(navigation.pageAllowed("equipments", true, "stable", false, false), true);
  const unknown = render(equipmentPages.EquipmentsPage, { ...props,
    result: ok([equipmentItem(1, { equipment_type: "new_type" })]),
    buildingsResult: { ok: false, error: "HTTP 503" }, vehiclesResult: ok([]) });
  assert.match(unknown, /Onbekend type \(new_type\)/);
  assert.match(unknown, /Overige \(1\)/);
  const unknownDetails = render(equipmentPages.EquipmentsPage, { ...props, selectedType: "new_type",
    result: ok([equipmentItem(1, { equipment_type: "new_type" })]),
    buildingsResult: { ok: false, error: "HTTP 503" } });
  assert.match(unknownDetails, /Gebouw 7/);
  assert.match(unknownDetails, /HTTP 503/);
  assert.match(render(equipmentPages.EquipmentsPage, { ...props, result: ok([]) }), /0 equipmentitems/);
  assert.match(render(equipmentPages.EquipmentsPage, { ...props,
    result: { ok: false, error: "HTTP 401" } }), /HTTP 401/);
});

test("equipment parsing rejects malformed responses and error reports include unknown equipment without account values", () => {
  for (const value of [{}, [equipmentItem(1, { size: -1 })], [equipmentItem(1, { equipment_type: null })],
    [equipmentItem(1, { vehicle_id: "10" })], [equipmentItem(1), equipmentItem(1)]]) {
    assert.throws(() => equipmentModel.parseEquipments(value));
  }
  const report = reports.generateErrorReport(reportInput({ equipments: ok([
    equipmentItem(1, { equipment_type: "new_type", caption: "PRIVATE" }), null,
  ]) }));
  assert.match(report, /onbekend equipmenttype new_type/);
  assert.match(report, /verwerkingsfout/);
  assert.doesNotMatch(report, /PRIVATE/);
});

test("equipment type details list only matching items and provide a back action", () => {
  const props = {
    result: ok([equipmentItem(43), equipmentItem(86, { equipment_type: "care_service", caption: "Other item" })]),
    buildingsResult: ok([]), vehiclesResult: ok([]), onShowDetails() {}, onBack() {},
  };
  assert.match(render(equipmentPages.EquipmentsPage, props), /Details van RC-Explosievenrobot/);
  assert.match(render(equipmentPages.EquipmentsPage, props), /Brandweer \(1\)/);
  const html = render(equipmentPages.EquipmentsPage, { ...props, selectedType: "bomb_disposal_robot" });
  assert.match(html, /1 equipmentitems van dit type/);
  assert.match(html, /Terug naar overzicht/);
  assert.match(html, /<td>43<\/td>/);
  assert.doesNotMatch(html, /Other item|Equipment per type/);
  assert.match(render(equipmentPages.EquipmentsPage, { ...props, selectedType: "missing" }), /0 equipmentitems van dit type/);
});

test("vehicle details offer searchable sortable rows, names, fallback locations and browser links", () => {
  const html = render(dashboardPages.VehicleDetailsPage, {
    result: ok([{ id: 123, caption: "Mijn voertuig", vehicle_type: 0, building_id: 7 },
      { id: 456, caption: "Ander type", vehicle_type: 1 }]),
    buildingsResult: ok([]), vehicleTypeId: 0, gameVersion: "politie", onBack() {},
  });
  assert.match(html, /Zoeken in Voertuigen/);
  assert.match(html, /aria-sort=/);
  assert.match(html, /Mijn voertuig/);
  assert.match(html, /Gebouw 7/);
  assert.doesNotMatch(html, /Ander type/);
  assert.equal(reference.allowedExternalUrl("https://politie.meldkamerspel.com/vehicles/123"),
    "https://politie.meldkamerspel.com/vehicles/123");
});

test("vehicle IDs are unformatted text with a separate browser button", () => {
  const html = render(dashboardPages.VehicleDetailsPage, {
    result: ok([{ id: 1234567, caption: "Mijn voertuig", vehicle_type: 0 }]),
    buildingsResult: ok([]), vehicleTypeId: 0,
  });
  assert.match(html, /<span>1234567<\/span>/);
  assert.match(html, /class="vehicle-open-button"/);
  assert.match(html, /Open voertuig 1234567 in browser/);
  assert.doesNotMatch(html, /1\.234\.567|class="text-link"/);
});

test("overview welcomes players, preserves zero balances and exposes refresh status and shortcuts", () => {
  const props = {
    data: { vehicles: ok([{}, {}]), buildings: ok([{}]),
      credits: ok({ credits_user_current: "123456", coins_user_current: 0 }) },
    username: "<Speler>", lastUpdated: new Date("2026-11-01T14:00:00Z"),
    loading: false, autoRefresh: true, refreshMinutes: 5, onNavigate() {}, onRefresh() {},
  };
  const html = render(app.OverviewSummary, props);
  assert.match(html, /Welkom terug, &lt;Speler&gt;/);
  assert.match(html, /123\.456/);
  assert.match(html, /<strong>0<\/strong>/);
  assert.match(html, /<strong>2<\/strong>/);
  assert.match(html, /Laatst opgehaald:/);
  assert.match(html, /elke 5 minuten/);
  for (const text of ["Mijn team", "Capaciteit", "Opleidingen", "Instellingen"]) assert.ok(html.includes(text));
  const loading = render(app.OverviewSummary, { ...props, loading: true, autoRefresh: false });
  assert.match(loading, /disabled=""/);
  assert.match(loading, /Automatisch vernieuwen staat uit/);
  assert.match(loading, /Je gegevens worden vernieuwd/);
  const invalid = render(app.OverviewSummary, { ...props,
    data: { ...props.data, credits: ok({ credits_user_current: "broken" }) } });
  assert.match(invalid, /role="alert"/);
  assert.match(invalid, /ongeldig formaat/);
  const failed = render(app.OverviewSummary, { ...props, username: null,
    data: { ...props.data, vehicles: { ok: false, error: "HTTP 503" },
      credits: { ok: false, error: "HTTP 401" } } });
  assert.match(failed, /HTTP 401/);
  assert.match(failed, /Niet beschikbaar/);
});

test("overview settings validate statistic and status keys without accepting malformed selections", () => {
  assert.deepEqual(pageData.parseOverviewStatistics('["coins","vehicles","coins"]'), ["coins", "vehicles"]);
  assert.deepEqual(pageData.parseOverviewStatistics('["beds","freeClassrooms","vehicleStatus:42","vehicleStatus:unknown"]'),
    ["beds", "freeClassrooms", "vehicleStatus:42", "vehicleStatus:unknown"]);
  for (const invalid of ["{}", "null", '["equipment"]', '["vehicles",null]', "[7]", "{",
    '["vehicleStatus:-1"]', '["vehicleStatus:1.5"]', '["vehicleStatus:01"]', '["vehicleStatus:9007199254740992"]']) {
    assert.throws(() => pageData.parseOverviewStatistics(invalid));
  }
});

test("saving page defaults rolls back earlier writes and reports failed recovery explicitly", () => {
  const previousStorage = globalThis.localStorage;
  const oldIncludes = '{"beds":false}';
  const values = new Map([["mks-progress-includes", oldIncludes], ["mks-progress-view", "compact"]]);
  const updates = { "mks-progress-includes": '{"beds":true}', "mks-progress-view": "normal" };
  let failRead = false;
  let failWrite = true;
  let failRollback = false;
  globalThis.localStorage = {
    getItem(key) { if (failRead) throw new Error("Lezen mislukt"); return values.get(key) ?? null; },
    setItem(key, value) {
      if (failWrite && key === "mks-progress-view" || failRollback && value === oldIncludes) throw new Error("Opslaan mislukt");
      values.set(key, value);
    },
    removeItem(key) { values.delete(key); },
  };
  try {
    const before = new Map(values);
    assert.throws(() => pageData.savePageSettings(updates), /Opslaan mislukt/);
    assert.deepEqual(values, before);
    values.delete("mks-progress-includes");
    assert.throws(() => pageData.savePageSettings(updates), /Opslaan mislukt/);
    assert.equal(values.has("mks-progress-includes"), false);
    values.set("mks-progress-includes", oldIncludes);
    failRead = true;
    assert.throws(() => pageData.savePageSettings(updates), /Lezen mislukt/);
    assert.deepEqual(values, before);
    failRead = false;
    failRollback = true;
    assert.throws(() => pageData.savePageSettings(updates), /vorige instellingen konden niet volledig worden hersteld/);
    failRollback = false;
    failWrite = false;
    pageData.savePageSettings(updates);
    assert.deepEqual(Object.fromEntries(values), updates);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
  }
});

test("overview statistic selection and order persist and failed changes keep the previous cards", async () => {
  const react = require("react");
  let state = [];
  let cursor = 0;
  const effects = [];
  const module = await loadModule("src/renderer/src/App.tsx", { react: {
    ...react,
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (value) => { state[index] = value; }];
    },
    useEffect(effect) {
      const index = cursor++;
      if (!(index in state)) { state[index] = true; effects.push(effect); }
    },
  } });
  const originalStorage = globalThis.localStorage;
  const values = new Map();
  let failRead = false;
  let failWrite = false;
  let destination;
  const buildingData = [
    { building_type: 2, patient_count: 4 },
    { building_type: 2, patient_count: 12 },
    { building_type: 5, prisoner_count: 1, extensions: [
      { caption: "Gevangeniscel", available: true }, { caption: "Extra cel", available: true },
    ] },
    { building_type: 4, schoolings: [{}], extensions: [{ caption: "Extra klaslokaal", available: true }] },
    { building_type: 8, schoolings: [{}, {}] },
  ];
  let data = {
    vehicles: ok([
      { vehicle_type: 1, fms_show: 1, fms_real: 4 }, { vehicle_type: 1, fms_show: 1 },
      { vehicle_type: 1, fms_show: 4 }, { vehicle_type: 1, fms_show: 42 }, { vehicle_type: 1 },
    ]),
    buildings: ok(buildingData), credits: ok({ credits: 10, coins: 0 }),
    equipments: ok([{ id: 1, equipment_type: "test", caption: "Test", building_id: 1, size: 1 }]),
    schoolings: ok({ result: [{ running: true }, { running: false }, { running: true }] }),
  };
  globalThis.localStorage = {
    getItem(key) { if (failRead) throw new Error("Lezen mislukt"); return values.get(key) ?? null; },
    setItem(key, value) { if (failWrite) throw new Error("Opslaan mislukt"); values.set(key, value); },
  };
  function nodes(node) {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(nodes);
    return [node, ...nodes(node.props?.children)];
  }
  const page = () => {
    cursor = 0;
    const result = module.OverviewSummary({
      data,
      username: "Test", lastUpdated: null, loading: false, autoRefresh: false, refreshMinutes: 5,
      onNavigate(value) { destination = value; }, onRefresh() {},
      onSelectVehicleStatus(value) { destination = `status:${value}`; },
    });
    effects.splice(0).forEach((effect) => effect());
    return nodes(result);
  };
  const cards = () => page().filter((node) => node.props?.className === "summary-card overview-stat");
  const toggle = (label, checked) => page().find((node) =>
    node.type === "label" && node.props.children[0].props.children === label)
    .props.children[1].props.onChange({ target: { checked } });
  const reset = () => page().find((node) => node.type?.name === "SettingsGroup").props.onReset();
  const resetDefaults = () => page().find((node) => node.type?.name === "SettingsDialog").props.onReset();
  const statusGroup = () => page().find((node) => node.type?.name === "SettingsGroup" && node.props.label === "Voertuigen per status");
  const error = () => page().find((node) => node.props?.role === "alert")?.props.children;
  const cardValue = (label) => cards().find((card) => card.key === label)?.props.children[1].props.children;
  const move = (label, direction) => page().find((node) =>
    node.type === "button" && node.props["aria-label"] === `${label} ${direction} verplaatsen`)
    .props.onClick({ currentTarget: { focus() {} } });
  try {
    page();
    assert.deepEqual(cards().map((card) => card.key), ["Voertuigen", "Gebouwen", "Credits", "Coins"]);
    move("Coins", "omhoog");
    move("Coins", "omhoog");
    assert.deepEqual(cards().map((card) => card.key), ["Voertuigen", "Coins", "Gebouwen", "Credits"]);
    state = [];
    page();
    assert.deepEqual(cards().map((card) => card.key), ["Voertuigen", "Coins", "Gebouwen", "Credits"]);
    move("Coins", "omlaag");
    const ordered = values.get("mks-overview-statistics");
    failWrite = true;
    move("Coins", "omhoog");
    assert.deepEqual(cards().map((card) => card.key), ["Voertuigen", "Gebouwen", "Coins", "Credits"]);
    assert.equal(values.get("mks-overview-statistics"), ordered);
    assert.match(error(), /Opslaan mislukt/);
    failWrite = false;
    page().find((node) => node.type === "button" && node.props.children === "Standaardvolgorde").props.onClick();
    assert.deepEqual(cards().map((card) => card.key), ["Voertuigen", "Gebouwen", "Credits", "Coins"]);
    values.delete("mks-overview-statistics");
    values.set("mks-overview-hidden-statistics", '["coins"]');
    state = [];
    page();
    assert.deepEqual(cards().map((card) => card.key), ["Voertuigen", "Gebouwen", "Credits"]);
    assert.equal(values.has("mks-overview-statistics"), false);
    toggle("Coins", true);
    assert.equal(cards().length, 4);
    assert.equal(values.get("mks-overview-hidden-statistics"), '["coins"]');
    toggle("Coins", false);
    toggle("Voertuigen", false);
    const saved = values.get("mks-overview-statistics");
    state = [];
    page();
    assert.deepEqual(cards().map((card) => card.key), ["Gebouwen", "Credits"]);
    cards()[0].props.onClick();
    assert.equal(destination, "buildings");
    failWrite = true;
    toggle("Credits", false);
    assert.match(error(), /Opslaan mislukt/);
    assert.equal(cards().length, 2);
    assert.equal(values.get("mks-overview-statistics"), saved);
    resetDefaults();
    assert.equal(cards().length, 2);
    assert.equal(values.get("mks-overview-statistics"), saved);
    reset();
    assert.equal(cards().length, 2);
    failWrite = false;
    toggle("Credits", false);
    toggle("Gebouwen", false);
    assert.equal(cards().length, 0);
    assert.ok(page().some((node) => node.props?.className === "empty-state" &&
      node.props.children.includes("Geen statistiekkaarten geselecteerd")));
    reset();
    assert.equal(cards().length, 10);
    assert.equal(error(), undefined);
    state = [];
    page();
    assert.equal(cards().length, 10);
    for (const [label, expected, target] of [
      ["Equipment", "1", "equipments"], ["Vrije ziekenhuisbedden", "6", "hospitals"],
      ["Vrije cellen", "1", "cells"], ["Lopende opleidingen", "2", "schoolings"],
      ["Vrije klaslokalen", "1", "progressdata"], ["Bezette klaslokalen", "3", "progressdata"],
    ]) {
      assert.equal(cardValue(label), expected, label);
      cards().find((card) => card.key === label).props.onClick();
      assert.equal(destination, target);
    }
    for (const label of ["Vrije ziekenhuisbedden", "Vrije klaslokalen"]) {
      assert.match(cards().find((card) => card.key === label).props.children[2].props.children, /bezetting boven capaciteit/);
    }
    for (const [label, expected, status] of [
      ["Voertuigen: Uitgerukt", "2", 1], ["Voertuigen: Beschikbaar", "1", 4],
      ["Voertuigen: Status 42", "1", 42], ["Voertuigen: Status onbekend", "1", null],
    ]) {
      toggle(label, true);
      assert.equal(cardValue(label), expected);
      cards().find((card) => card.key === label).props.onClick();
      assert.equal(destination, `status:${status}`);
    }
    move("Voertuigen: Uitgerukt", "omhoog");
    assert.equal(cards()[9].key, "Voertuigen: Uitgerukt");
    const mixedOrder = cards().map((card) => card.key);
    reset();
    assert.deepEqual(cards().map((card) => card.key), mixedOrder);
    state = [];
    page();
    assert.deepEqual(cards().map((card) => card.key), mixedOrder);
    assert.equal(cardValue("Voertuigen: Status 42"), "1");
    data = { ...data, vehicles: ok([]), buildings: ok([]), equipments: ok([]), schoolings: ok([]) };
    for (const label of ["Vrije ziekenhuisbedden", "Vrije cellen", "Lopende opleidingen",
      "Equipment", "Vrije klaslokalen", "Bezette klaslokalen", "Voertuigen: Status 42"]) {
      assert.equal(cardValue(label), "0", label);
    }
    data = { ...data, vehicles: { ok: false, error: "Voertuigen offline" },
      buildings: ok([{}]), equipments: { ok: false, error: "Equipment offline" }, schoolings: ok([{}]) };
    for (const label of ["Equipment", "Vrije ziekenhuisbedden", "Vrije cellen", "Lopende opleidingen",
      "Vrije klaslokalen", "Bezette klaslokalen", "Voertuigen: Status 42"]) {
      assert.equal(cardValue(label), "Niet beschikbaar", label);
    }
    assert.match(error(), /Equipment offline/);
    assert.match(error(), /building_type/);
    assert.match(error(), /gestartstatus/);
    assert.match(error(), /Voertuigen offline/);
    page().find((node) => node.type?.name === "SettingsGroup").props.onClear();
    statusGroup().props.onClear();
    assert.equal(cards().length, 0);
    assert.equal(error(), undefined);
    data = { ...data, vehicles: ok([]), buildings: ok(buildingData), equipments: ok([]), schoolings: ok([]) };
    reset();
    values.set("mks-overview-statistics", '["unknown"]');
    state = [];
    page();
    assert.match(error(), /overzichtsinstellingen zijn ongeldig/);
    assert.equal(values.get("mks-overview-statistics"), '["unknown"]');
    reset();
    assert.equal(error(), undefined);
    toggle("Voertuigen: Uitgerukt", true);
    resetDefaults();
    assert.deepEqual(cards().map((card) => card.key), ["Voertuigen", "Gebouwen", "Credits", "Coins"]);
    state = [];
    page();
    assert.deepEqual(cards().map((card) => card.key), ["Voertuigen", "Gebouwen", "Credits", "Coins"]);
    failRead = true;
    state = [];
    page();
    assert.match(error(), /Lezen mislukt/);
  } finally {
    if (originalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalStorage;
  }
});

test("about page presents version and usage privacy and remains available without signing in", () => {
  for (const channel of ["stable", "dev", "test"]) {
    assert.equal(navigation.pageAllowed("about", false, channel, false, false), true);
    const html = render(app.AboutPage, { appInfo: { version: "2026.11.01.15.40", channel } });
    assert.match(html, /Over de app/);
    assert.match(html, /Versie 2026.11.01.15.40/);
    assert.match(html, /Gebruiksregistratie/);
    assert.match(html, /Over MKS Dashboard/);
    assert.match(html, /Privacy/);
    assert.match(html, /Links &amp; credits/);
    assert.match(html, /onafhankelijk project/);
    assert.match(html, new RegExp(channel === "test" ? "TST" : channel === "dev" ? "Beta" : "Stable"));
    assert.match(html, /href="https:\/\/github.com\/MKS-Dashboard\/mks-dashboard-v2\/releases"/);
    assert.match(html, /Bijdragers/);
    assert.match(html, /Missionfiles-All-Versions/);
    assert.match(html, /Je SessionID en overige spelgegevens worden niet meegestuurd/);
    assert.match(html, /GitHub-issues ophalen/);
    assert.match(html, /Bugs en featureverzoeken/);
  }
});

test("packaged TST builds use separate storage and never configure or perform updates", async () => {
  const folder = await mkdtemp(join(tmpdir(), "mks-tst-test-"));
  const previousResourcesPath = process.resourcesPath;
  try {
    process.resourcesPath = folder;
    const handlers = new Map();
    const calls = [];
    const sender = { setWindowOpenHandler() {}, on() {} };
    const window = { webContents: sender, loadFile: async () => {}, loadURL: async () => {} };
    const electronApp = {
      isPackaged: true, getVersion: () => "0.1.0-tst.42", getPath: () => folder,
      setName: (name) => calls.push(["name", name]),
      setPath: (key, value) => calls.push([key, value]),
      setAppUserModelId: (id) => calls.push(["id", id]), on() {},
      whenReady: () => ({ then: (callback) => callback() }),
    };
    const autoUpdater = new Proxy({}, { get() { throw new Error("TST mag updater niet gebruiken"); },
      set() { throw new Error("TST mag updater niet configureren"); } });
    await loadModule("src/main/index.ts", {
      electron: { app: electronApp, BrowserWindow: function () { return window; },
        ipcMain: { handle: (key, handler) => handlers.set(key, handler) } },
      "electron-updater": { autoUpdater },
    });
    assert.ok(calls.some(([key, name]) => key === "name" && name === "MKS Dashboard TST"));
    assert.ok(calls.some(([key, path]) => key === "userData" && path === join(folder, "MKS Dashboard TST")));
    if (process.platform === "win32") assert.ok(calls.some(([key, id]) => key === "id" && id === "com.mksdashboard.desktop.tst"));
    const event = { sender };
    assert.deepEqual(handlers.get("app:info")(event), { version: "0.1.0-tst.42", channel: "test" });
    await assert.rejects(handlers.get("updates:check")(event), /niet beschikbaar voor TST/);
    await assert.rejects(handlers.get("updates:install")(event), /geen update/);
    assert.equal(navigation.pageAllowed("rawResponses", false, "test", false, true), true);
    assert.equal(infoblocks.infoblocksAllowed("test", true), true);
  } finally {
    process.resourcesPath = previousResourcesPath;
    await rm(folder, { recursive: true, force: true });
  }
});

test("desktop issue overview shows open issues and next release without PRs or closed issues", () => {
  const issue = (number, title, labels = [], state = "open") => ({ number, title, labels, state });
  const html = render(pages.DesktopIssuesContent, { onRefresh() {}, result: ok([
    issue(17, "Nieuwe functie", [{ name: "enhancement" }, { name: "next release" }]),
    issue(16, "Sessieprobleem", ["bug", "internal-label"]),
    issue(19, "Extra functie", ["feature"]),
    issue(15, "Al uitgebracht", ["next release"], "closed"),
    { ...issue(18, "Pull request"), pull_request: {} },
  ]) });
  assert.match(html, /Volgende release/);
  assert.equal((html.match(/Nieuwe functie/g) ?? []).length, 1);
  assert.equal((html.match(/Sessieprobleem/g) ?? []).length, 1);
  assert.doesNotMatch(html, /Al uitgebracht|Pull request/);
  assert.match(html, /<td>Feature<\/td>/);
  assert.match(html, /<td>Bug<\/td>/);
  assert.doesNotMatch(html, /enhancement|next release|internal-label|>Labels</);
  assert.equal((html.match(/<td>Feature<\/td>/g) ?? []).length, 2);
  assert.match(html, /geen garantie/);
  for (const result of [ok({}), ok([{ number: "bad" }]), ok([issue(1, "Test", [null])]),
    { ok: false, error: "GitHub HTTP 403" }]) {
    const failed = render(pages.DesktopIssuesContent, { onRefresh() {}, result });
    assert.match(failed, /ongeldig|geen lijst|HTTP 403/);
  }
  assert.match(render(pages.DesktopIssuesContent, { onRefresh() {}, result: null }), /role="status"/);
  assert.match(render(pages.DesktopIssuesContent, { onRefresh() {}, result: ok([]) }), /Volgende release/);
});

test("usage notice discloses collected fields under more details without claiming consent", () => {
  const html = render(app.UsageRegistrationNotice);
  assert.match(html, /De app verzamelt gebruiksgegevens/);
  assert.match(html, /<summary>Meer details<\/summary>/);
  for (const field of ["speler-ID", "spelersnaam", "appversie", "Beta", "developer", "eerste en laatste gebruik"]) {
    assert.ok(html.includes(field));
  }
  assert.doesNotMatch(html, /Hugging Face|akkoord|toestemming|<details[^>]* open/i);
});

test("usage registration persists successful Amsterdam days, serializes calls and sends only identity fields", async () => {
  const folder = await mkdtemp(join(tmpdir(), "mks-usage-test-"));
  try {
    const file = join(folder, "days.json");
    let date = new Date("2026-11-01T22:59:00Z");
    const calls = [];
    const request = async (url, options) => {
      calls.push(JSON.parse(options.body));
      assert.equal(url, "https://piet2001-mks.hf.space/users/log");
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "manual");
      assert.equal(options.credentials, "omit");
      assert.deepEqual(Object.keys(options.headers).sort(), ["Accept", "Content-Type"]);
      return new Response(null, { status: 204 });
    };
    const account = { user_id: "12345", user_name: " ExampleUser ", sessionid: "SECRET", coins: 10 };
    const metadata = { versie: "2026.11.01.15.40", beta: true };
    const log = usage.createUserUsageLogger(file, metadata, request, () => date);
    await Promise.all([log(account), log(account), log(account)]);
    assert.deepEqual(calls, [{ userid: 12345, username: "ExampleUser", ...metadata }]);
    const restarted = usage.createUserUsageLogger(file, metadata, request, () => date);
    await restarted(account);
    assert.equal(calls.length, 1);
    await restarted({ user_id: 99, user_name: "OtherUser" });
    assert.equal(calls.length, 2);
    date = new Date("2026-11-01T23:00:00Z");
    await restarted(account);
    assert.equal(calls.length, 3);
    assert.equal(usage.usageDay(date), "2026-11-02");
    assert.equal(usage.usageDay(new Date("2026-07-01T22:00:00Z")), "2026-07-02");
    assert.doesNotMatch(await readFile(file, "utf8"), /SECRET|ExampleUser|OtherUser/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("usage failures allow retries, reject invalid identities and never ignore corrupt day storage", async () => {
  const folder = await mkdtemp(join(tmpdir(), "mks-usage-test-"));
  try {
    const file = join(folder, "days.json");
    let calls = 0;
    const log = usage.createUserUsageLogger(file, { versie: "0.1.0", beta: false }, async (_url, options) => {
      calls++;
      assert.equal(JSON.parse(options.body).beta, false);
      assert.equal(JSON.parse(options.body).versie, "0.1.0");
      if (calls === 1) throw new Error("Network unavailable");
      return new Response(null, { status: calls === 2 ? 503 : 200 });
    });
    const account = { user_id: 12345, user_name: "ExampleUser" };
    await assert.rejects(log(account), /Network unavailable/);
    await assert.rejects(log(account), /HTTP 503/);
    await log(account);
    await log(account);
    assert.equal(calls, 3);
    for (const invalid of [null, {}, { user_id: -1, user_name: "User" }, { user_id: 1.5, user_name: "User" },
      { user_id: 1, user_name: " " }, { user_id: 1, user_name: "x".repeat(201) }]) {
      await assert.rejects(log(invalid), /accountgegevens|ongeldig/);
    }
    const { writeFile } = await import("node:fs/promises");
    await writeFile(file, "invalid json");
    const corrupt = usage.createUserUsageLogger(file, { versie: "0.1.0", beta: false },
      async () => { throw new Error("Should not send"); });
    await assert.rejects(corrupt(account), SyntaxError);
    await assert.rejects(corrupt(account), SyntaxError);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("login help explains how to copy the SessionID in Chrome, Edge and Firefox without exposing it", () => {
  const html = render(app.SessionIdInstructions);
  assert.match(html, /<details class="session-help"><summary>Hoe vind ik mijn SessionID\?/);
  assert.match(html, /https:\/\/meldkamerspel\.com/);
  assert.match(html, /log in op je spelaccount/);
  assert.match(html, /<kbd>F12<\/kbd>/);
  assert.match(html, /Chrome \/ Edge:.*Application \(Applicatie\)/);
  assert.match(html, /Firefox:.*Storage \(Opslag\)/);
  assert.match(html, /Cookies/);
  assert.match(html, /<code>_session_id<\/code>.*Value \(Waarde\)/);
  assert.match(html, /niet de cookienaam/);
  assert.match(html, /SessionID opslaan en ophalen/);
  assert.match(html, /deel deze nooit/);
  assert.doesNotMatch(html, /<details[^>]* open/);
});

test("error reports aggregate unknown types, all failed sources and malformed records without raw account data", () => {
  reports.clearReportIssues();
  const result = reports.generateErrorReport({
    ...reportInput({
      vehicles: ok([{ vehicle_type: 9999, caption: "PRIVATE VEHICLE" }, { vehicle_type: 9999 }, null, { vehicle_type: 0 }]),
      buildings: ok([{ building_type: 8888, caption: "PRIVATE BUILDING" }]),
      allianceBuildings: ok([{ building_type: 8888, specialization: { type: "new_type" } }]),
      schoolings: ok({ result: null }),
      credits: ok({ user_name: "PRIVATE PLAYER" }),
      missions: { ok: false, error: "HTTP 503 https://meldkamerspel.com?_session_id=SECRET&x=1" },
      allianceEvents: { ok: false, error: "HTTP 401" },
    }),
    updateStatus: { state: "error", message: "Update HTTP 502" },
    errors: ["Instelling ongeldig"],
  });
  assert.match(result, /onbekend voertuigtype 9999 \(2 keer\)/);
  assert.match(result, /Gebouwen .*onbekend gebouwtype 8888/);
  assert.match(result, /Teamgebouwen .*onbekend gebouwtype 8888/);
  assert.match(result, /onbekende specialisatie new_type/);
  assert.match(result, /record 3: verwerkingsfout/);
  assert.match(result, /Opleidingen .*verwerkingsfout/);
  assert.match(result, /HTTP 503/);
  assert.match(result, /HTTP 401/);
  assert.match(result, /Update HTTP 502/);
  assert.match(result, /Instelling ongeldig/);
  assert.match(result, /31-10-2026, 13:00:00/);
  assert.doesNotMatch(result, /PRIVATE|SECRET|onbekend voertuigtype 0/);
});

test("error reports distinguish unavailable snapshots from valid empty data and expose the settings action", () => {
  reports.clearReportIssues();
  assert.match(reports.generateErrorReport(reportInput()), /nog geen dashboardgegevens/i);
  const report = reports.generateErrorReport(reportInput({ vehicles: ok([]), buildings: ok([]), schoolings: ok({ result: [] }) }));
  assert.match(report, /Huidige bevindingen \(0\)/);
  assert.match(report, /Geen problemen gevonden/);
  assert.match(render(reportPanel.ErrorReportPanel, { ...reportInput(), errors: [] }), /Genereer error rapport/);
});

test("reported reference failures clear on recovery and session errors clear on logout", async () => {
  reports.clearReportIssues();
  const previousWindow = globalThis.window;
  try {
    globalThis.window = { mksDashboard: { loadReference: async () => ({ ok: false, error: "Reference HTTP 503" }) } };
    await reports.loadReportedReference("missions:nl_NL");
    reports.recordAppIssue("Runtime", new Error("Runtime issue"));
    assert.match(reports.generateErrorReport(reportInput()), /missions:nl_NL: Reference HTTP 503/);
    assert.match(reports.generateErrorReport(reportInput()), /Runtime issue/);
    globalThis.window.mksDashboard.loadReference = async () => ok([]);
    await reports.loadReportedReference("missions:nl_NL");
    assert.doesNotMatch(reports.generateErrorReport(reportInput()), /Reference HTTP 503/);
    globalThis.window.mksDashboard.loadReference = async () => { throw new Error("IPC failed"); };
    await assert.rejects(reports.loadReportedReference("suggestions"), /IPC failed/);
    assert.match(reports.generateErrorReport(reportInput()), /suggestions: IPC failed/);
    reports.clearReportIssues();
    assert.doesNotMatch(reports.generateErrorReport(reportInput()), /Runtime issue|IPC failed/);
  } finally {
    globalThis.window = previousWindow;
    reports.clearReportIssues();
  }
});

test("report redaction handles query, encoded separator and JSON-style SessionID fields", () => {
  for (const message of ['?_session_id=SECRET&x=1', 'sessionid: SECRET', '"session_id":"SECRET"', '_session_id%3DSECRET']) {
    assert.doesNotMatch(reports.reportMessage(message), /SECRET/);
    assert.match(reports.reportMessage(message), /afgeschermd/);
  }
});

test("native report save writes the exact text and handles cancel, invalid sender and filesystem errors", async () => {
  const folder = await mkdtemp(join(tmpdir(), "mks-report-test-"));
  try {
    const handlers = new Map();
    const sender = { setWindowOpenHandler() {}, on() {} };
    const owner = { webContents: sender, loadFile: async () => {}, loadURL: async () => {} };
    let selection = { canceled: false, filePath: join(folder, "report.txt") };
    const BrowserWindow = function () { return owner; };
    BrowserWindow.fromWebContents = () => owner;
    const app = {
      isPackaged: false, getVersion: () => "0.1.0", getPath: () => folder,
      setName() {}, setPath() {}, setAppUserModelId() {}, on() {},
      whenReady: () => ({ then: (callback) => callback() }),
    };
    await loadModule("src/main/index.ts", {
      electron: { app, BrowserWindow, ipcMain: { handle: (key, handler) => handlers.set(key, handler) },
        dialog: { showSaveDialog: async () => selection } },
      "electron-updater": { autoUpdater: {} },
    });
    const save = handlers.get("report:save");
    const report = "MKS Dashboard - errorrapport\nOnbekend voertuigtype 9999\n";
    assert.equal(await save({ sender }, report), true);
    assert.equal(await readFile(selection.filePath, "utf8"), report);
    selection = { canceled: true };
    assert.equal(await save({ sender }, report), false);
    await assert.rejects(save({ sender: {} }, report), /niet afkomstig/);
    await assert.rejects(save({ sender }, ""), /geldige tekst/);
    await assert.rejects(save({ sender }, {}), /geldige tekst/);
    selection = { canceled: false };
    await assert.rejects(save({ sender }, report), /bestandslocatie/);
    selection = { canceled: false, filePath: join(folder, "missing", "report.txt") };
    await assert.rejects(save({ sender }, report), /ENOENT/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("game requests use cookie authentication only for account endpoints and never fall back to URLs", async () => {
  const folder = await mkdtemp(join(tmpdir(), "mks-cookie-test-"));
  const previousFetch = globalThis.fetch;
  try {
    const handlers = new Map();
    const sender = { setWindowOpenHandler() {}, on() {} };
    const owner = { webContents: sender, loadFile: async () => {}, loadURL: async () => {} };
    const electronApp = {
      isPackaged: false, getVersion: () => "0.1.0", getPath: () => folder,
      setName() {}, setPath() {}, setAppUserModelId() {}, on() {},
      whenReady: () => ({ then: (callback) => callback() }),
    };
    await loadModule("src/main/index.ts", {
      electron: { app: electronApp, BrowserWindow: function () { return owner; },
        ipcMain: { handle: (key, handler) => handlers.set(key, handler) } },
      "electron-updater": { autoUpdater: {} },
    });
    const event = { sender };
    const setSession = handlers.get("auth:set-session-id");
    const load = handlers.get("dashboard:load");
    const accountPaths = new Set([
      "/api/vehicles", "/api/equipments", "/api/buildings", "/api/alliance_buildings", "/api/userinfo",
      "/api/allianceinfo", "/api/schoolings", "/api/alliance_schoolings",
    ]);
    let status = 200;
    let hasSession = false;
    const requests = [];
    let registrations = 0;
    globalThis.fetch = async (url, options) => {
      const parsed = new URL(url);
      if (parsed.hostname === "piet2001-mks.hf.space") {
        registrations++;
        assert.equal(options.headers.Cookie, undefined);
        assert.deepEqual(JSON.parse(options.body), { userid: 12345, username: "ExampleUser", versie: "0.1.0", beta: true });
        return new Response(null, { status: 204 });
      }
      requests.push(parsed.pathname);
      assert.equal(parsed.origin, "https://meldkamerspel.com");
      assert.equal(parsed.search, "");
      assert.equal(options.redirect, "manual");
      assert.equal(options.headers.Accept, "application/json");
      assert.equal(options.headers.Cookie,
        hasSession && accountPaths.has(parsed.pathname) ? "_session_id=TEST%2Fsession==" : undefined);
      return status === 200
        ? Response.json(parsed.pathname === "/api/userinfo" ? { user_id: 12345, user_name: "ExampleUser" } : [])
        : new Response(null, { status });
    };
    for (const invalid of ["", " ", "a;b", "a\r\nCookie: evil", 'a"b', "a,b", "a b", "a\\b", "é", "a".repeat(513), null]) {
      await assert.rejects(setSession(event, invalid, false), /geldige SessionID/);
    }
    const anonymous = await load(event);
    assert.equal(requests.length, 3);
    assert.equal(anonymous.vehicles.ok, false);
    assert.match(anonymous.vehicles.error, /Voer eerst/);
    await setSession(event, " TEST%2Fsession== ", false);
    hasSession = true;
    requests.length = 0;
    const data = await load(event);
    assert.equal(requests.length, 11);
    assert.deepEqual(new Set(requests.filter((path) => accountPaths.has(path))), accountPaths);
    for (const result of Object.values(data)) {
      assert.equal(result.ok, true);
      assert.doesNotMatch(result.requestUrl, /session|afgeschermd/);
    }
    await assert.rejects(handlers.get("usage:log")({ sender: {} }), /niet afkomstig/);
    await handlers.get("usage:log")(event);
    await handlers.get("usage:log")(event);
    assert.equal(registrations, 1);
    for (status of [401, 302, 403, 503]) {
      requests.length = 0;
      const failed = await load(event);
      assert.equal(requests.length, 11);
      assert.equal(failed.credits.ok, false);
      assert.equal(failed.credits.errorCode, [401, 302].includes(status) ? "session-invalid" : undefined);
      assert.equal(pageData.dashboardSessionStatus(failed), [401, 302].includes(status) ? "invalid" : "unverified");
      for (const key of ["missions", "pointsOfInterest", "allianceEvents"]) {
        assert.equal(failed[key].errorCode, undefined);
      }
      if ([401, 302].includes(status)) assert.match(failed.credits.error, /SessionID is verlopen of ongeldig/);
      assert.doesNotMatch(JSON.stringify(failed), /TEST%2Fsession|_session_id/);
    }
    const gameFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
    const offline = await load(event);
    assert.equal(pageData.dashboardSessionStatus(offline), "unverified");
    assert.equal(offline.credits.errorCode, undefined);
    assert.match(offline.credits.error, /fetch failed/);
    globalThis.fetch = gameFetch;
    await setSession(event, "TEST%2Fsession==", false);
    status = 200;
    assert.equal(pageData.dashboardSessionStatus(await load(event)), "valid");
    await handlers.get("auth:logout")(event);
    await assert.rejects(handlers.get("usage:log")(event), /accountgegevens/);
    hasSession = false;
    status = 200;
    requests.length = 0;
    await load(event);
    assert.equal(requests.length, 3);
  } finally {
    globalThis.fetch = previousFetch;
    await rm(folder, { recursive: true, force: true });
  }
});

test("refresh intervals default to five minutes and never refresh before the configured threshold", () => {
  assert.equal(refreshInterval.defaultRefreshMinutes, 5);
  assert.equal(refreshInterval.parseRefreshMinutes("5"), 5);
  assert.equal(refreshInterval.parseRefreshMinutes("1"), 1);
  for (const value of ["", "0", "-1", "1.5", "NaN", "Infinity", "9007199254740992"]) {
    assert.throws(() => refreshInterval.parseRefreshMinutes(value), /minimaal 1/);
  }
  assert.equal(refreshInterval.refreshDue(1000, 300999, 5), false);
  assert.equal(refreshInterval.refreshDue(1000, 301000, 5), true);
  assert.equal(refreshInterval.refreshCountdown(1000, 1000, 5), "05:00");
  assert.equal(refreshInterval.refreshCountdown(1000, 2000, 5), "04:59");
  assert.equal(refreshInterval.refreshCountdown(1000, 300999, 5), "00:01");
  assert.equal(refreshInterval.refreshCountdown(1000, 301000, 5), "00:00");
  assert.equal(refreshInterval.refreshCountdown(1000, 400000, 5), "00:00");
  assert.equal(refreshInterval.refreshCountdown(1000, 1000, 1), "01:00");
  assert.equal(refreshInterval.refreshDue(1000, 301000, 10), false);
});

test("schoolings support API result wrappers and show actual course fields for own and team data", () => {
  const course = { id: 1, education_title: "Duikopleiding", building_id: 7, running: true,
    open_spaces: 0, finish_time: "2026-10-31T12:00:00Z" };
  for (const alliance of [false, true]) {
    for (const payload of [[course], { result: [course] }]) {
      const html = render(pages.SchoolingsPage, { result: ok(payload), alliance });
      assert.match(html, /Duikopleiding/);
      assert.match(html, /31-10-2026/);
      assert.match(html, /Vrije plaatsen/);
      assert.equal(html.includes("Deelnemers"), false);
      assert.equal(html.includes("Niet beschikbaar"), false);
      assert.match(html, /<td>0<\/td><td>Ja<\/td>/);
      assert.equal(html.includes('role="alert"'), false);
    }
  }
  assert.equal(schoolings.schoolingRecords({ result: Array(501).fill(course) }).length, 501);
  assert.match(render(pages.SchoolingsPage, { result: ok({ result: [] }), alliance: true }), /Geen resultaten/);
  for (const payload of [{}, { result: null }, { result: {} }, { result: [null] }]) {
    assert.throws(() => schoolings.schoolingRecords(payload), /ongeldig|geldige lijst/);
    assert.match(render(pages.SchoolingsPage, { result: ok(payload) }), /role="alert"/);
  }
});

test("own and team schoolings sort end dates chronologically in both directions", () => {
  const courses = [
    { education_title: "Maart", finish_time: "2026-03-01T12:00:00Z" },
    { education_title: "Januari", finish_time: "2026-01-31T12:00:00Z" },
    { education_title: "Ochtend", ends_at: "2025-12-01T08:00:00Z" },
    { education_title: "Middag", end_time: Date.parse("2025-12-01T14:00:00Z") / 1000 },
    { education_title: "Ongeldig", finish_time: "onbekend" },
    { education_title: "Ontbreekt" },
  ];
  for (const alliance of [false, true]) {
    const table = pages.SchoolingsPage({ result: ok({ result: courses }), alliance });
    const order = (column, descending = false) => {
      const html = render(pages.DataTable, { ...table.props, initialColumn: column, initialDescending: descending });
      return [...html.matchAll(/<tr><td>([^<]*)<\/td>/g)].map((match) => match[1]);
    };
    assert.deepEqual(order(4), ["Ochtend", "Middag", "Januari", "Maart", "Ongeldig", "Ontbreekt"]);
    assert.deepEqual(order(4, true), ["Maart", "Januari", "Middag", "Ochtend", "Ongeldig", "Ontbreekt"]);
    assert.deepEqual(order(0), ["Januari", "Maart", "Middag", "Ochtend", "Ongeldig", "Ontbreekt"]);
  }
});

test("navigation hides account pages when logged out and keeps Dev options independent", () => {
  const accountPages = navigation.navigationPages.filter((item) => !infoblocks.isInfoblockPage(item.key));
  for (const { key } of accountPages) {
    assert.equal(navigation.pageAllowed(key, false, "dev", true, true), false);
    assert.equal(navigation.pageAllowed(key, true, "stable", false, false), true);
  }
  assert.equal(navigation.pageAllowed("overview", false, "stable", false, false), true);
  assert.equal(navigation.pageAllowed("settings", false, "dev", false, false), true);
  assert.equal(navigation.pageAllowed("settings", false, "stable", false, false), true);
  assert.equal(navigation.pageAllowed("settings", true, "stable", true, true), true);
  assert.equal(navigation.pageAllowed("settings", false, undefined, false, false), true);
  for (const key of [...infoblocks.infoblockPages, "rawResponses"]) {
    assert.equal(navigation.pageAllowed(key, false, "dev", true, true), true);
    assert.equal(navigation.pageAllowed(key, true, "stable", true, true), false);
    assert.equal(navigation.pageAllowed(key, true, "dev", false, false), false);
  }
});

test("web-style groups contain unique known pages and keep team pages together", () => {
  const grouped = navigation.navigationGroups.flatMap((group) => group.pages);
  assert.equal(new Set(grouped).size, grouped.length);
  for (const key of grouped) assert.ok(navigation.navigationPages.some((item) => item.key === key));
  assert.deepEqual(navigation.navigationGroups.find((group) => group.label === "Voertuigen").pages,
    ["vehicles", "vehicleUsage"]);
  assert.deepEqual(navigation.navigationGroups.find((group) => group.label === "Team").pages,
    ["allianceInfo", "allianceBuildings", "teamHospitals", "teamCells", "allianceSchoolings"]);
});

test("account usernames use the API field and the same fallback as account details", () => {
  for (const [payload, expected] of [
    [{ user_name: " Speler ", name: "Andere naam" }, "Speler"],
    [{ name: "Legacyspeler" }, "Legacyspeler"],
    [{ user_name: 42 }, null], [{ user_name: " " }, null], [[], null], [null, null],
  ]) {
    assert.equal(pageData.accountUsername(ok(payload)), expected);
  }
  assert.equal(pageData.accountUsername(undefined), null);
  assert.equal(pageData.accountUsername({ ok: false, error: "HTTP 503" }), null);
  assert.match(render(pages.AccountPage, { result: ok({ user_name: "Speler" }) }), /Speler/);
});

test("account balances use real userinfo fields, preserve zero and support legacy data", () => {
  const html = render(pages.AccountPage, { result: ok({
    user_name: "Speler", credits_user_current: 123456, coins_user_current: 0, credits_user_total: 987654,
    credits: 111, coins: 222, credits_total: 333,
    user_toplist_position: 1234, user_level_title: "Hoofdcentralist",
  }) });
  assert.match(html, />123\.456</);
  assert.match(html, />987\.654</);
  assert.match(html, />Coins<\/td><td>0</);
  assert.match(html, />Plek op ranglijst<\/td><td>1\.234</);
  assert.match(html, />Rang<\/td><td>Hoofdcentralist</);
  assert.equal(html.includes("Niet beschikbaar"), false);
  const legacy = render(pages.AccountPage, { result: ok({ name: "Speler", credits: 123, coins: 4, credits_total: 567 }) });
  assert.match(legacy, />123</);
  assert.match(legacy, />567</);
  assert.match(legacy, />Plek op ranglijst<\/td><td>Niet beschikbaar</);
  assert.match(legacy, />Rang<\/td><td>Niet beschikbaar</);
  assert.match(render(pages.AccountPage, { result: ok({ user_name: "Speler" }) }), /Niet beschikbaar/);
});

test("raw responses preserve complete JSON, show the request URL and escape API content", () => {
  const payload = Array.from({ length: 501 }, (_, id) => ({ id, caption: id === 500 ? "<script>last</script>" : "Voertuig" }));
  const data = { vehicles: { ...ok(payload), requestUrl: "https://meldkamerspel.com/api/vehicles?_session_id=[afgeschermd]" } };
  const html = render(rawPages.RawResponsesPage, { data });
  assert.match(html, /https:\/\/meldkamerspel.com\/api\/vehicles\?_session_id=\[afgeschermd\]/);
  assert.match(html, /&quot;id&quot;: 500/);
  assert.match(html, /&lt;script&gt;last&lt;\/script&gt;/);
  assert.equal(html.includes("<script>"), false);
  assert.match(html, /value="allianceEvents"/);
});

test("account numbers returned as strings use Dutch thousands and decimal separators", () => {
  const html = render(pages.AccountPage, { result: ok({
    user_name: "27063", credits_user_current: "27063", coins_user_current: "0",
    credits_user_total: "1234567.5", user_toplist_position: "1234", user_level_title: "12345",
  }) });
  assert.match(html, />Credits<\/td><td>27\.063</);
  assert.match(html, />Coins<\/td><td>0</);
  assert.match(html, />Totaal verdiende credits<\/td><td>1\.234\.567,5</);
  assert.match(html, />Plek op ranglijst<\/td><td>1\.234</);
  assert.match(html, />Naam<\/td><td>27063</);
  assert.match(html, />Rang<\/td><td>12345</);
});

test("raw responses explicitly present missing data, empty successes and failed requests", () => {
  assert.match(render(rawPages.RawResponsesPage, { data: null }), /Klik op Gegevens ophalen/);
  assert.match(render(rawPages.RawResponsesPage, { data: { vehicles: ok([]) } }), />\[\]<\/pre>/);
  const failure = render(rawPages.RawResponsesPage, {
    data: { vehicles: { ok: false, error: "De game-API gaf HTTP 503 terug.", requestUrl: "https://meldkamerspel.com/api/vehicles" } },
  });
  assert.match(failure, /role="alert"/);
  assert.match(failure, /HTTP 503/);
  assert.equal(failure.includes("<pre"), false);
});

test("infoblocks require Dev and explicit opt-in, and classify all ten public pages", () => {
  assert.equal(infoblocks.infoblocksAllowed("dev", true), true);
  assert.equal(infoblocks.infoblocksAllowed("dev", false), false);
  assert.equal(infoblocks.infoblocksAllowed("stable", true), false);
  assert.equal(infoblocks.infoblocksAllowed(undefined, true), false);
  assert.equal(infoblocks.infoblockPages.length, 10);
  for (const page of ["vehicles", "buildings", "allianceBuildings", "progressdata", "credits", "allianceInfo", "settings"]) {
    assert.equal(infoblocks.isInfoblockPage(page), false);
  }
  for (const page of infoblocks.infoblockPages) assert.equal(infoblocks.isInfoblockPage(page), true);
});

test("reference data permits only known keys and does not forward session credentials", async () => {
  assert.throws(() => reference.referenceUrl("missions:../../secret"), /niet toegestaan/);
  assert.throws(() => reference.referenceUrl("https://example.com"), /niet toegestaan/);
  assert.ok(reference.referenceUrl("missions:nl_NL").endsWith("/Missions/nl_NL.json"));
  let requests = 0;
  const result = await reference.loadReference("suggestions", async (url, options) => {
    requests++;
    assert.equal(new URL(url).hostname, "api.github.com");
    assert.equal(new URL(url).searchParams.has("_session_id"), false);
    assert.equal("Authorization" in options.headers, false);
    return Response.json(requests === 1 ? Array(100).fill({ number: 1 }) : [{ number: 2 }]);
  });
  assert.equal(result.ok, true);
  assert.equal(result.data.length, 101);
  assert.equal(requests, 2);
});

test("desktop issues use this repository and paginate without account credentials", async () => {
  let page = 0;
  const result = await reference.loadReference("desktopIssues", async (url, options) => {
    page++;
    const parsed = new URL(url);
    assert.equal(parsed.pathname, "/repos/MKS-Dashboard/mks-dashboard-v2/issues");
    assert.equal(parsed.searchParams.get("state"), "open");
    assert.equal(parsed.searchParams.get("page"), String(page));
    assert.deepEqual(options.headers, { Accept: "application/json" });
    return Response.json(page === 1 ? Array(100).fill({ number: 17 }) : []);
  });
  assert.equal(page, 2);
  assert.equal(result.ok, true);
  assert.equal(result.data.length, 100);
});

test("external links are HTTPS and limited to expected public hosts", () => {
  assert.equal(reference.allowedExternalUrl("https://github.com/MKS-Dashboard/mks-dashboard.github.io/issues/1"),
    "https://github.com/MKS-Dashboard/mks-dashboard.github.io/issues/1");
  for (const url of ["file:///secret", "https://evil.test", "https://github.com.evil.test", "https://user:password@github.com"]) {
    assert.throws(() => reference.allowedExternalUrl(url));
  }
});

test("public reference HTTP errors remain explicit failures", async () => {
  const result = await reference.loadReference("missions:nl_NL",
    async () => new Response("", { status: 503 }));
  assert.equal(result.ok, false);
  assert.match(result.error, /HTTP 503/);
});

test("credit statistics split ordinary, planned and alliance missions and handle empty buckets", () => {
  assert.deepEqual(pageData.creditStatistics([
    { average_credits: 100, additional: {} }, { average_credits: 300, additional: {} },
    { average_credits: 800, additional: { guard_mission: true } },
    { average_credits: 2000, additional: { only_alliance_mission: true } },
  ]), [2, 200, 1, 800, 1, 2000]);
  assert.deepEqual(pageData.creditStatistics([]), [0, "Geen missies", 0, "Geen missies", 0, "Geen missies"]);
  assert.throws(() => pageData.creditStatistics([{ average_credits: "100", additional: {} }]), /creditwaarde/);
});

test("missing team nicknames stay blank while configured nicknames remain visible", () => {
  for (const caption of [undefined, null, "", "Bijnaam"]) {
    const html = render(pages.AlliancePage, { result: ok({
      id: 7, name: "Demoteam", users: [{ name: "Speler", caption, roles: [] }],
    }) });
    assert.ok(html.includes(`<td>Speler</td><td>${caption ?? ""}</td>`));
  }
});

test("team overview presents finance and members without JSON", () => {
  const html = render(pages.AlliancePage, { result: ok({
    id: 7, name: "Demoteam", rank: 3, credits_total: 12000, credits_current: 500, finance_active: true,
    users: [{ id: 1, name: "Speler", caption: "Bijnaam", roles: ["admin"] }],
  }) });
  assert.match(html, /Demoteam/);
  assert.match(html, /Teamkas ingeschakeld/);
  assert.match(html, /Speler/);
  assert.match(html, /admin/);
  assert.equal(html.includes("<pre"), false);
});

test("building inventory uses standplaats and storage building, not equipment vehicle assignments", () => {
  const vehiclesResult = ok([
    { id: 10, building_id: 7, vehicle_type: 1, caption: "Eigen wagen", fms_show: 4 },
    { id: 11, building_id: 8, vehicle_type: 1, caption: "Externe wagen", fms_show: 2 },
    { id: 12, building_id: 7, vehicle_type: 9999 },
    { id: 13, vehicle_type: 1, caption: "Zonder standplaats" },
  ]);
  const props = {
    building: { id: 7, name: "Kazerne Noord" }, vehiclesResult, gameVersion: "politie",
    equipmentsResult: ok([
      equipmentItem(43, { vehicle_id: 11, assigned_vehicle_id: 10 }),
      equipmentItem(44, { building_id: 8, vehicle_id: 10, caption: "Andere opslag" }),
      equipmentItem(45, { equipment_type: "new_type", caption: "", assigned_vehicle_id: 999 }),
    ]),
    onBack() {},
  };
  const html = render(dashboardPages.BuildingInventoryPage, props);
  assert.match(html, /Kazerne Noord/);
  assert.match(html, /Eigen wagen/);
  assert.match(html, /Type 9999/);
  assert.match(html, /Status onbekend/);
  assert.match(html, /Beschikbaar/);
  assert.match(html, /<td>Externe wagen<\/td><td>Eigen wagen<\/td>/);
  assert.match(html, /Onbekend type \(new_type\)/);
  assert.match(html, /Voertuig 999/);
  assert.doesNotMatch(html, /Andere opslag|Zonder standplaats/);
  assert.equal((html.match(/Open voertuig /g) ?? []).length, 2);
  assert.match(html, /Zoeken in Voertuigen bij dit gebouw/);
  assert.match(html, /Zoeken in Equipment bij dit gebouw/);
  const actions = [];
  const tree = dashboardPages.BuildingInventoryPage({ ...props,
    onShowVehicleDetails: (id) => actions.push(id), onShowEquipmentDetails: (type) => actions.push(type) });
  const tables = [];
  const visit = (element) => {
    if (!element || typeof element !== "object") return;
    if (element.type?.name === "DataTable") tables.push(element);
    require("react").Children.toArray(element.props?.children).forEach(visit);
  };
  visit(tree);
  assert.equal(tables[0].props.rows[0].url, "https://politie.meldkamerspel.com/vehicles/10");
  tables[0].props.rows[0].onDetails();
  tables[1].props.rows[0].onDetails();
  assert.deepEqual(actions, [1, "bomb_disposal_robot"]);
});

test("building inventory distinguishes empty, unavailable and malformed sources independently", () => {
  const props = { building: { id: 7 }, vehiclesResult: ok([]), equipmentsResult: ok([]), onBack() {} };
  const html = render(dashboardPages.BuildingInventoryPage, props);
  assert.match(html, /Geen voertuigen aan dit gebouw gekoppeld/);
  assert.match(html, /Geen equipment aan dit gebouw gekoppeld/);
  const failedVehicles = render(dashboardPages.BuildingInventoryPage, { ...props,
    vehiclesResult: { ok: false, error: "Voertuig API offline" },
    equipmentsResult: ok([equipmentItem(43, { vehicle_id: 10 })]),
  });
  assert.match(failedVehicles, /Voertuigen konden niet worden geladen: Voertuig API offline/);
  assert.match(failedVehicles, /Voertuignamen bij equipment zijn niet beschikbaar/);
  assert.match(failedVehicles, /Voertuig 10/);
  assert.match(failedVehicles, /Robot/);
  assert.doesNotMatch(failedVehicles, /Geen voertuigen aan dit gebouw gekoppeld/);
  const failedEquipment = render(dashboardPages.BuildingInventoryPage, { ...props,
    vehiclesResult: ok([{ id: 10, building_id: 7, vehicle_type: 1, caption: "Werkende wagen" }]),
    equipmentsResult: { ok: false, error: "Equipment API offline" },
  });
  assert.match(failedEquipment, /Werkende wagen/);
  assert.match(failedEquipment, /Equipment kon niet worden geladen: Equipment API offline/);
  assert.doesNotMatch(failedEquipment, /Geen equipment aan dit gebouw gekoppeld/);
  const malformed = render(dashboardPages.BuildingInventoryPage, { ...props,
    vehiclesResult: ok({}), equipmentsResult: ok([{}]),
  });
  assert.match(malformed, /Voertuigen konden niet worden geladen/);
  assert.match(malformed, /Equipment kon niet worden geladen/);
  const noId = render(dashboardPages.BuildingInventoryPage, { ...props, building: {} });
  assert.match(noId, /Dit gebouw heeft geen ID/);
  assert.doesNotMatch(noId, /Geen voertuigen aan dit gebouw gekoppeld|Gebouw undefined/);
});

test("own building locations open inventory, return to overview and handle removed buildings", async () => {
  const react = require("react");
  const state = [];
  let cursor = 0;
  const pages = await loadModule("src/renderer/src/DashboardPages.tsx", { react: {
    ...react,
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], (value) => { state[index] = value; }];
    },
  } });
  const props = {
    result: ok([{ id: 7, caption: "Kazerne Noord", building_type: 0 }, { caption: "Zonder ID", building_type: 0 }]),
    vehiclesResult: ok([]), equipmentsResult: ok([]),
  };
  const page = () => { cursor = 0; return pages.BuildingLocationsPage(props); };
  const locations = react.Children.toArray(page().props.children).find((child) => child.props?.title === "Gebouwlocaties");
  assert.equal(locations.props.rows[1].onDetails, undefined);
  locations.props.rows[0].onDetails();
  let details = page();
  assert.equal(details.props.building.id, 7);
  assert.equal(details.props.vehiclesResult, props.vehiclesResult);
  details.props.onBack();
  assert.match(renderToStaticMarkup(page()), /Gebouwlocaties/);
  locations.props.rows[0].onDetails();
  props.result = ok([]);
  assert.match(renderToStaticMarkup(page()), /Dit gebouw is niet meer beschikbaar/);
  for (const alliance of [false, true]) {
    assert.doesNotMatch(render(dashboardPages.BuildingsPage, { ...props, alliance }), /Gebouwlocaties/);
  }
  assert.ok(navigation.navigationGroups.find((group) => group.label === "Gebouwen").pages.includes("buildingLocations"));
  assert.equal(navigation.pageAllowed("buildingLocations", false, "stable", false, false), false);
  assert.equal(navigation.pageAllowed("buildingLocations", true, "stable", false, false), true);
  assert.match(render(dashboardPages.BuildingLocationsPage, { ...props, result: ok([]) }), /Geen gebouwen in bezit/);
  assert.match(render(dashboardPages.BuildingLocationsPage, { ...props, result: { ok: false, error: "Gebouwen offline" } }), /Gebouwen offline/);
});

test("hospital and cell tables mark occupancy with text and highlight, for own and team buildings", () => {
  const hospitals = ok([
    { id: 1, caption: "Bijna vol ziekenhuis", building_type: 2, patient_count: 8 },
    { id: 2, caption: "Vol ziekenhuis", building_type: 2, patient_count: 10 },
    { id: 3, caption: "Overvol ziekenhuis", building_type: 2, patient_count: 11 },
    { id: 4, caption: "Ruim ziekenhuis", building_type: 2, patient_count: 7 },
  ]);
  for (const alliance of [false, true]) {
    const html = render(pages.BuildingDetailsPage, { result: hospitals, kind: "hospitals", alliance });
    assert.match(html, /class="row-warning"><td>Bijna vol ziekenhuis/);
    assert.match(html, /80% - Bijna vol/);
    assert.match(html, /class="row-danger"><td>Vol ziekenhuis/);
    assert.match(html, /100% - Vol/);
    assert.match(html, /110% - Boven capaciteit/);
    assert.match(html, /70% - Ruimte beschikbaar/);
    const cells = render(pages.BuildingDetailsPage, { kind: "cells", alliance, result: ok([
      { building_type: alliance ? 12 : 5, prisoner_count: alliance ? 8 : 4,
        extensions: alliance ? [] : Array.from({ length: 5 }, () => ({ caption: "Extra cel", available: true })) },
    ]) });
    assert.match(cells, /80% - Bijna vol/);
    assert.match(cells, /row-warning/);
  }
  const noCapacity = render(pages.BuildingDetailsPage, { kind: "cells", result: ok([
    { caption: "Geen cellen", building_type: 5 },
    { caption: "Foutieve bezetting", building_type: 5, prisoner_count: 1 },
  ]) });
  assert.match(noCapacity, /Geen capaciteit/);
  assert.match(noCapacity, /Geen capaciteit; bezetting gemeld/);
  assert.doesNotMatch(noCapacity, /NaN|Infinity|0%/);
  assert.match(render(pages.BuildingDetailsPage, { kind: "cells", result: { ok: false, error: "Bron offline" } }), /Bron offline/);
});

test("progress occupancy labels cover resource bars and compact circles without warning for schools", async () => {
  const data = {
    buildings: ok([
      { building_type: 2, patient_count: 8 },
      { building_type: 5, prisoner_count: 1, extensions: [{ caption: "Extra cel", available: true }] },
      { building_type: 4, schoolings: [{}] },
    ]),
    allianceBuildings: ok([{ building_type: 2, patient_count: 10 }]),
  };
  const normal = render(dashboardPages.ProgressPage, { data });
  assert.equal((normal.match(/capacity-status-warning/g) ?? []).length, 1);
  assert.equal((normal.match(/capacity-status-danger/g) ?? []).length, 2);
  assert.match(normal, /Bijna vol/);
  assert.match(normal, />Vol</);
  assert.match(normal, /Geen capaciteit/);
  const react = require("react");
  let cursor = 0;
  const compactPages = await loadModule("src/renderer/src/DashboardPages.tsx", { react: {
    ...react,
    useState(initial) { return [cursor++ === 0 ? true : initial, () => {}]; },
  } });
  const compact = render(compactPages.ProgressPage, { data });
  assert.match(compact, /class="capacity-circle" role="meter"/);
  assert.equal((compact.match(/capacity-status-warning/g) ?? []).length, 1);
  assert.equal((compact.match(/capacity-status-danger/g) ?? []).length, 2);
  assert.match(compact, /Bijna vol/);
  assert.match(compact, />Vol</);
  const overflow = render(dashboardPages.CapacityCircle, {
    label: "Eigen", capacity: { total: 0, used: 1 }, occupancyWarnings: true,
  });
  assert.match(overflow, /Geen capaciteit; bezetting gemeld/);
  assert.match(overflow, /meer bezetting/);
  assert.doesNotMatch(overflow, /NaN|Infinity/);
});

test("building details show names, active specializations and accurate local capacity", () => {
  const result = ok([
    { id: 10, caption: "Centraal ziekenhuis", building_type: 2, patient_count: 7, level: 3,
      extensions: [{ caption: "Groot ziekenhuis", available: true }], specialization: { type: "airport", active: false } },
  ]);
  const html = render(pages.BuildingDetailsPage, { result, kind: "hospitals" });
  assert.match(html, /Centraal ziekenhuis/);
  assert.match(html, />23</);
  assert.match(html, />16</);
  const specializations = render(pages.BuildingDetailsPage, { result, kind: "specializations" });
  assert.match(specializations, /Luchthaven Specialisatie/);
  assert.match(specializations, />Nee</);
});

test("unavailable and empty accounts are explicit, not loading indefinitely", () => {
  assert.match(render(pages.AlliancePage, { result: ok({}) }), /geen beschikbare teamgegevens/);
  assert.match(render(pages.BuildingDetailsPage, { result: ok([]), kind: "cells" }), /Geen resultaten gevonden/);
  assert.match(render(pages.SchoolingsPage, { result: { ok: false, error: "API niet beschikbaar" } }), /API niet beschikbaar/);
});
