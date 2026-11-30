import assert from "node:assert/strict";
import test from "node:test";
import {
  parseVehicles, parseVehicleUsage, parseBuildings, vehicleOverview, vehicleUsage, buildingOverview, capacityOverview, capacityStatus,
} from "../src/renderer/src/dashboard-model.ts";
import vehicleCatalog from "../src/renderer/src/data/vehicles.json" with { type: "json" };
import groupCatalog from "../src/renderer/src/data/vehicle-groups.json" with { type: "json" };
import valueCatalog from "../src/renderer/src/data/vehicle-values.json" with { type: "json" };

const building = (building_type, fields = {}) => ({ building_type, extensions: [], ...fields });
const extension = (caption, fields = {}) => ({ caption, available: true, enabled: true, ...fields });

test("vehicles show real type names, groups and weighted water capacity", () => {
  const overview = vehicleOverview(parseVehicles([
    { vehicle_type: 0 }, { vehicle_type: 1 }, { vehicle_type: 1 }, { vehicle_type: 16 },
  ]));
  assert.equal(overview.total, 4);
  const fire = overview.categories.find((category) => category.category === "Brandweer");
  assert.equal(fire.total, 3);
  assert.equal(fire.types.find((type) => type.id === 1).count, 2);
  assert.equal(fire.groups.find((group) => group.name === "Tankautospuiten").count, 3);
  assert.equal(fire.values.find((value) => value.name === "Liters Water (geen Boost)").count, 4500);
});

test("all types are counted without the old 200-record limit, including unknown types", () => {
  const overview = vehicleOverview(parseVehicles([
    ...Array.from({ length: 250 }, () => ({ vehicle_type: 1 })), { vehicle_type: 999 },
  ]));
  assert.equal(overview.total, 251);
  assert.equal(overview.categories[0].total, 250);
  assert.equal(overview.unknown[0].count, 1);
});

test("vehicle categories follow the catalog, including new services and Rijkswaterstaat aliases", () => {
  const overview = vehicleOverview(parseVehicles([
    { vehicle_type: 81 }, { vehicle_type: 104 }, { vehicle_type: 110 }, { vehicle_type: 144 },
  ]));
  assert.equal(overview.categories.find((category) => category.category === "Rijkswaterstaat").total, 2);
  assert.equal(overview.categories.filter((category) => category.name === "Rijkswaterstaat").length, 1);
  assert.equal(overview.categories.find((category) => category.category === "Militair").types[0].id, 110);
  assert.equal(overview.categories.find((category) => category.category === "Incidentenbestrijding").types[0].id, 144);

  vehicleCatalog.push(
    { id: 99991, name: "Testvoertuig", description: "Test", categories: ["Nieuwe hulpdienst"] },
    { id: 99992, name: "Zonder categorie", description: "Test", categories: [] },
  );
  groupCatalog.push({ name: "Testgroep", vehicles: [99991, 1], categories: ["Nieuwe hulpdienst"] });
  valueCatalog.push({ name: "Testwaarde", vehicles: [{ id: 99991, amount: 3 }], categories: ["Nieuwe hulpdienst"] });
  try {
    const updated = vehicleOverview(parseVehicles([
      { vehicle_type: 99991 }, { vehicle_type: 99992 }, { vehicle_type: 1 },
    ]));
    const category = updated.categories.find((item) => item.category === "Nieuwe hulpdienst");
    assert.equal(category.name, "Nieuwe hulpdienst");
    assert.equal(category.tone, "");
    assert.equal(category.types[0].id, 99991);
    assert.equal(category.groups[0].count, 2);
    assert.equal(category.values[0].count, 3);
    assert.equal(updated.categories.find((item) => item.category === "Overige").types[0].id, 99992);
    assert.deepEqual(vehicleUsage(parseVehicleUsage([{ vehicle_type: 99991, fms_show: 4 }]))[0].categories,
      ["Nieuwe hulpdienst"]);
  } finally {
    vehicleCatalog.splice(-2);
    groupCatalog.pop();
    valueCatalog.pop();
  }
});

test("vehicle usage aggregates visible statuses per type, including missing and unfamiliar statuses", () => {
  const rows = vehicleUsage(parseVehicleUsage([
    { vehicle_type: 1, fms_show: 2, fms_real: 7 }, { vehicle_type: 1, fms_show: 2 },
    { vehicle_type: 1, fms_show: 0 }, { vehicle_type: 1 },
    { vehicle_type: 9999, fms_show: 42 }, { vehicle_type: 9999, fms_show: null },
  ]));
  assert.deepEqual(rows.find((item) => item.id === 1), {
    id: 1, name: "TS 8/9", categories: ["Brandweer"], total: 4,
    statuses: [{ status: 0, count: 1 }, { status: 2, count: 2 }, { status: null, count: 1 }],
  });
  assert.deepEqual(rows.find((item) => item.id === 9999), {
    id: 9999, name: "Onbekend voertuigtype 9999", categories: ["Overige"], total: 2,
    statuses: [{ status: 42, count: 1 }, { status: null, count: 1 }],
  });
  assert.deepEqual(vehicleUsage(parseVehicleUsage([])), []);
  for (const status of [-1, 1.5, "2", {}, false]) {
    assert.throws(() => parseVehicleUsage([{ vehicle_type: 1, fms_show: status }]), /fms_show/);
  }
});

test("buildings normalize small stations and count levels and SAR hangars without mutating API data", () => {
  const raw = [
    building(0, { small_building: true }),
    building(9, { level: 2 }),
    building(21, { extensions: [extension("SAR Helikopter Hangar"), extension("Extra SAR Helikopter Hangar")] }),
  ];
  const before = structuredClone(raw);
  const overview = buildingOverview(parseBuildings(raw));
  assert.equal(overview.physical, 3);
  assert.equal(overview.technical, 6);
  assert.deepEqual(overview.types.find((row) => row.name === "Brandweer, Kazerne (Klein)"),
    { name: "Brandweer, Kazerne (Klein)", physical: 1, technical: 1 });
  assert.equal(overview.types.find((row) => row.name === "SAR Helikopter platform").technical, 2);
  assert.deepEqual(raw, before);
});

test("extensions and specializations are aggregated with explicit unknown status", () => {
  const overview = buildingOverview(parseBuildings([
    building(0, {
      extensions: [extension("Schuimblussing"), extension("Schuimblussing", { enabled: false }), { caption: "Schuimblussing" }],
      specialization: { type: "fire_support" },
    }),
  ]));
  assert.deepEqual(overview.extensions[0],
    { name: "Schuimblussing", count: 3, active: 1, inactive: 1, pending: 1 });
  assert.equal(overview.specializations[0].name, "Schuimblussing Specialisatie");
});

test("progress counts beds, cells and classrooms using only available capacity", () => {
  const own = capacityOverview(parseBuildings([
    building(2, { level: 3, patient_count: 7, extensions: [extension("Groot ziekenhuis"), extension("Groot ziekenhuis", { available: false })] }),
    building(5, { prisoner_count: 2, extensions: [extension("Extra cel"), extension("Grote gevangenis")] }),
    building(4, { schoolings: [{}, {}], extensions: [extension("Extra klaslokaal"), extension("Extra klaslokaal", { available: false })] }),
  ]));
  assert.deepEqual(own.beds, { total: 23, used: 7 });
  assert.deepEqual(own.cells, { total: 11, used: 2 });
  assert.deepEqual(own.schools[0], { name: "Brandweer, Academie", total: 2, used: 2 });
  const team = capacityOverview(parseBuildings([
    building(12, { prisoner_count: 5, extensions: [extension("Extra cel")] }),
  ]), true);
  assert.deepEqual(team.cells, { total: 11, used: 5 });
});

test("occupancy warnings use exact thresholds and distinguish zero capacity and overflow", () => {
  for (const [used, total, label, tone] of [
    [7999, 10000, "Ruimte beschikbaar", undefined],
    [4, 5, "Bijna vol", "warning"],
    [9999, 10000, "Bijna vol", "warning"],
    [10, 10, "Vol", "danger"],
    [11, 10, "Boven capaciteit", "danger"],
    [0, 0, "Geen capaciteit", undefined],
    [1, 0, "Geen capaciteit; bezetting gemeld", "danger"],
  ]) {
    const status = capacityStatus({ used, total });
    assert.equal(status.label, label);
    assert.equal(status.tone, tone);
  }
});

test("empty accounts have zero capacity and invalid API shapes report errors", () => {
  assert.deepEqual(capacityOverview([]).beds, { total: 0, used: 0 });
  assert.equal(buildingOverview([]).technical, 0);
  assert.throws(() => parseVehicles({}), /geen lijst/);
  assert.throws(() => parseVehicles([{}]), /vehicle_type/);
  assert.throws(() => parseBuildings([building(2, { extensions: [{}] })]), /zonder naam/);
  assert.throws(() => parseBuildings([building(2, { patient_count: "7" })]), /patient_count/);
});
