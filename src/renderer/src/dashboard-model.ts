import vehicles from "./data/vehicles.json" with { type: "json" };
import groups from "./data/vehicle-groups.json" with { type: "json" };
import values from "./data/vehicle-values.json" with { type: "json" };
import buildings from "./data/buildings.json" with { type: "json" };
import specializations from "./data/specializations.json" with { type: "json" };
import schools from "./data/schools.json" with { type: "json" };
import equipments from "./data/equipments.json" with { type: "json" };

const catalog = { vehicles, groups, values, buildings, specializations, schools };

export interface Vehicle {
  id?: number;
  type: number;
  buildingId?: number;
  name?: string;
}

export interface Equipment {
  id: number;
  type: string;
  name: string;
  buildingId: number;
  vehicleId: number | null;
  assignedVehicleId: number | null;
  size: number;
}

export function parseEquipments(data: unknown): Equipment[] {
  function id(value: unknown, field: string): number {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`Het API-veld '${field}' is geen geldig ID.`);
    }
    return value;
  }
  const ids = new Set<number>();
  return array(data).map((item) => {
    const record = object(item);
    const equipmentId = id(record.id, "id");
    if (ids.has(equipmentId)) throw new Error("De equipmentgegevens bevatten een dubbel ID.");
    ids.add(equipmentId);
    if (typeof record.equipment_type !== "string" || !record.equipment_type.trim() ||
      typeof record.caption !== "string") {
      throw new Error("De equipmentgegevens bevatten een ongeldig type of naam.");
    }
    return {
      id: equipmentId, type: record.equipment_type, name: record.caption,
      buildingId: id(record.building_id, "building_id"),
      vehicleId: record.vehicle_id == null ? null : id(record.vehicle_id, "vehicle_id"),
      assignedVehicleId: record.assigned_vehicle_id == null ? null : id(record.assigned_vehicle_id, "assigned_vehicle_id"),
      size: number(record.size, "size"),
    };
  });
}

export interface Extension {
  caption: string;
  enabled?: boolean;
  available?: boolean;
}

export interface Building {
  id?: number;
  name?: string;
  type: number;
  small: boolean;
  level: number;
  patients: number;
  prisoners: number;
  schoolings: number;
  extensions: Extension[];
  specialization?: string;
  specializationActive?: boolean;
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Een API-record heeft een ongeldig formaat.");
  }
  return value as Record<string, unknown>;
}

function number(value: unknown, field: string, optional = false): number {
  if (optional && (value === undefined || value === null)) return 0;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Het API-veld '${field}' is geen geldig getal.`);
  }
  return value;
}

function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("De API heeft geen lijst teruggegeven.");
  return value;
}

export function parseVehicles(value: unknown): Vehicle[] {
  return array(value).map((item) => {
    const record = object(item);
    return { 
      id: record.id == null ? undefined : number(record.id, "id"),
      type: number(record.vehicle_type, "vehicle_type"),
      buildingId: record.building_id == null ? undefined : number(record.building_id, "building_id"),
      name: typeof record.caption === "string" ? record.caption : undefined,
    };
  });
}

export function parseVehicleUsage(value: unknown): (Vehicle & { status: number | null })[] {
  const records = array(value);
  const vehicles = parseVehicles(records);
  return vehicles.map((vehicle, index) => {
    const status = object(records[index]).fms_show;
    if (status != null && (typeof status !== "number" || !Number.isSafeInteger(status) || status < 0)) {
      throw new Error("Het API-veld 'fms_show' is geen geldige voertuigstatus.");
    }
    return { ...vehicle, status: status ?? null };
  });
}

export function vehicleUsage(vehicles: (Vehicle & { status: number | null })[]) {
  const types = new Map<number, { name: string; categories: string[]; total: number; statuses: Map<number | null, number> }>();
  for (const vehicle of vehicles) {
    let type = types.get(vehicle.type);
    if (!type) {
      const info = catalog.vehicles.find((item) => item.id === vehicle.type);
      const categories = [...new Set(info?.categories.map(vehicleCategoryKey) ?? [])];
      type = { name: info?.name ?? `Onbekend voertuigtype ${vehicle.type}`,
        categories: categories.length ? categories : ["Overige"], total: 0, statuses: new Map() };
      types.set(vehicle.type, type);
    }
    type.total++;
    type.statuses.set(vehicle.status, (type.statuses.get(vehicle.status) ?? 0) + 1);
  }
  return [...types].map(([id, type]) => ({
    id, name: type.name, categories: type.categories, total: type.total,
    statuses: [...type.statuses].map(([status, count]) => ({ status, count }))
      .sort((a, b) => a.status === null ? 1 : b.status === null ? -1 : a.status - b.status),
  })).sort((a, b) => a.name.localeCompare(b.name, "nl") || a.id - b.id);
}

export function parseBuildings(value: unknown): Building[] {
  return array(value).map((item) => {
    const record = object(item);
    const specialization = record.specialization == null ? undefined : object(record.specialization).type;
    if (specialization !== undefined && typeof specialization !== "string") {
      throw new Error("De API heeft een ongeldige gebouwspecialisatie teruggegeven.");
    }
    return {
      id: record.id == null ? undefined : number(record.id, "id"),
      name: typeof record.caption === "string" ? record.caption : undefined,
      type: number(record.building_type, "building_type"),
      small: record.small_building === true,
      level: number(record.level, "level", true),
      patients: number(record.patient_count, "patient_count", true),
      prisoners: number(record.prisoner_count, "prisoner_count", true),
      schoolings: record.schoolings == null ? 0 : array(record.schoolings).length,
      specialization,
      specializationActive: record.specialization == null ? undefined :
        typeof object(record.specialization).active === "boolean" ? object(record.specialization).active === true : undefined,
      extensions: record.extensions == null ? [] : array(record.extensions).map((item) => {
        const extension = object(item);
        if (typeof extension.caption !== "string") {
          throw new Error("De API heeft een uitbreiding zonder naam teruggegeven.");
        }
        if (
          (extension.enabled !== undefined && typeof extension.enabled !== "boolean") ||
          (extension.available !== undefined && typeof extension.available !== "boolean")
        ) {
          throw new Error("De API heeft een ongeldige uitbreidingstatus teruggegeven.");
        }
        return {
          caption: extension.caption,
          enabled: extension.enabled,
          available: extension.available,
        };
      }),
    };
  });
}

const alphabetical = <T extends { name: string }>(rows: T[]): T[] =>
  rows.sort((a, b) => a.name.localeCompare(b.name, "nl"));

const vehicleCategoryPresentation = new Map<string, { name: string; tone: string }>([
  ["Brandweer", { name: "Brandweer", tone: "fire" }],
  ["Ambulance", { name: "Ambulance", tone: "medical" }],
  ["Politie", { name: "Politie", tone: "police" }],
  ["Kustwacht", { name: "Kustwacht / Waterredding", tone: "rescue" }],
  ["Rijkswaterstaat", { name: "Rijkswaterstaat", tone: "medical" }],
]);

function vehicleCategoryKey(category: string): string {
  return category === "RWS" ? "Rijkswaterstaat" : category;
}

export function vehicleCategoryInfo(category: string): { name: string; tone: string } {
  const key = vehicleCategoryKey(category);
  return vehicleCategoryPresentation.get(key) ?? { name: key, tone: "" };
}

export function vehicleOverview(vehicles: Vehicle[]) {
  const counts = new Map<number, number>();
  for (const vehicle of vehicles) counts.set(vehicle.type, (counts.get(vehicle.type) ?? 0) + 1);
  const types = alphabetical(catalog.vehicles.map((type) => ({
    ...type,
    categories: [...new Set(type.categories.length ? type.categories.map(vehicleCategoryKey) : ["Overige"])],
    count: counts.get(type.id) ?? 0,
  })));
  const categoryNames = [...new Set([
    ...types.flatMap((type) => type.categories),
    ...catalog.groups.flatMap((group) => group.categories.map(vehicleCategoryKey)),
    ...catalog.values.flatMap((value) => value.categories.map(vehicleCategoryKey)),
  ])];
  const preferredOrder = [...vehicleCategoryPresentation.keys()];
  categoryNames.sort((a, b) => {
    const aIndex = preferredOrder.indexOf(a);
    const bIndex = preferredOrder.indexOf(b);
    if (aIndex !== -1 || bIndex !== -1) return (aIndex === -1 ? preferredOrder.length : aIndex) -
      (bIndex === -1 ? preferredOrder.length : bIndex);
    return a.localeCompare(b, "nl");
  });
  const unknown = [...counts].filter(([id]) => !catalog.vehicles.some((type) => type.id === id));
  return {
    total: vehicles.length,
    categories: categoryNames.map((category) => ({
      category,
      ...vehicleCategoryInfo(category),
      total: types.filter((type) => type.categories.includes(category)).reduce((sum, type) => sum + type.count, 0),
      types: types.filter((type) => type.count > 0 && type.categories.includes(category)),
      groups: alphabetical(catalog.groups
        .filter((group) => group.categories.some((item) => vehicleCategoryKey(item) === category) && group.vehicles.length > 1)
        .map((group) => ({
          name: group.name,
          count: group.vehicles.reduce((sum, id) => sum + (counts.get(id) ?? 0), 0),
          description: group.vehicles.map((id) =>
            catalog.vehicles.find((type) => type.id === id)?.name ?? `Type ${id}`).join(", "),
        })).filter((group) => group.count > 0)),
      values: catalog.values
        .filter((value) => value.categories.some((item) => vehicleCategoryKey(item) === category))
        .map((value) => ({
          name: value.name,
          count: value.vehicles.reduce((sum, type) => sum + (counts.get(type.id) ?? 0) * type.amount, 0),
        })).filter((value) => value.count > 0),
    })),
    unknown: unknown.map(([id, count]) => ({ name: `Onbekend voertuigtype ${id}`, count })),
  };
}

function normalizedBuildingType(building: Pick<Building, "type" | "small">): number {
  return building.small
    ? catalog.buildings.find((type) => type.id === building.type)?.smallId ?? building.type
    : building.type;
}

export function buildingTypeName(building: Pick<Building, "type" | "small">): string {
  const typeId = normalizedBuildingType(building);
  return catalog.buildings.find((type) => type.id === typeId)?.name ?? `Onbekend gebouwtype ${typeId}`;
}

export function buildingOverview(buildings: Building[]) {
  const normalized = buildings.map((building) => ({
    ...building,
    type: normalizedBuildingType(building),
  }));
  const types = catalog.buildings.map((type) => {
    const matching = normalized.filter((building) => building.type === type.id);
    const technical = type.countExtensions
      ? normalized.filter((building) => type.extensionBuildings.some((id) => id === building.type))
        .reduce((sum, building) => sum + building.extensions.filter((extension) =>
          type.extensionNames.some((name) => name === extension.caption)).length, 0)
      : type.countBuilding
        ? matching.reduce((sum, building) => sum + 1 + (type.countLevels ? building.level : 0), 0)
        : 0;
    return { name: type.name, physical: matching.length, technical };
  });
  for (const building of normalized) {
    if (catalog.buildings.some((type) => type.id === building.type)) continue;
    const name = `Onbekend gebouwtype ${building.type}`;
    const row = types.find((type) => type.name === name);
    if (row) { row.physical++; row.technical++; }
    else types.push({ name, physical: 1, technical: 1 });
  }
  const extensions = new Map<string, { name: string; count: number; active: number; inactive: number; pending: number }>();
  const specializations = new Map<string, { name: string; count: number }>();
  for (const building of buildings) {
    for (const extension of building.extensions) {
      const row = extensions.get(extension.caption) ??
        { name: extension.caption, count: 0, active: 0, inactive: 0, pending: 0 };
      row.count++;
      if (extension.enabled === true) row.active++;
      else if (extension.enabled === false) row.inactive++;
      else row.pending++;
      extensions.set(extension.caption, row);
    }
    if (building.specialization) {
      const type = building.specialization;
      const name = catalog.specializations.find((item) => item.type === type)?.name ?? `Specialisatie ${type}`;
      const row = specializations.get(type) ?? { name, count: 0 };
      row.count++;
      specializations.set(type, row);
    }
  }
  return {
    physical: buildings.length,
    technical: types.reduce((sum, type) => sum + type.technical, 0),
    types: alphabetical(types.filter((type) => type.physical > 0 || type.technical > 0)),
    extensions: alphabetical([...extensions.values()]),
    specializations: alphabetical([...specializations.values()]),
  };
}

export interface Capacity {
  total: number;
  used: number;
}

export function capacityStatus(capacity: Capacity): { label: string; tone?: "warning" | "danger" } {
  if (capacity.total === 0) return capacity.used > 0
    ? { label: "Geen capaciteit; bezetting gemeld", tone: "danger" }
    : { label: "Geen capaciteit" };
  if (capacity.used > capacity.total) return { label: "Boven capaciteit", tone: "danger" };
  if (capacity.used === capacity.total) return { label: "Vol", tone: "danger" };
  if (capacity.used / capacity.total >= 0.8) return { label: "Bijna vol", tone: "warning" };
  return { label: "Ruimte beschikbaar" };
}

export function capacityOverview(buildings: Building[], alliance = false) {
  const extensionCount = (building: Building, captions: string[]) =>
    building.extensions.filter((extension) => extension.available === true && captions.includes(extension.caption)).length;
  const sum = (type: number, capacity: (building: Building) => number, used: (building: Building) => number): Capacity =>
    buildings.filter((building) => building.type === type).reduce((sum, building) => ({
      total: sum.total + capacity(building),
      used: sum.used + used(building),
    }), { total: 0, used: 0 });
  return {
    beds: sum(2, (building) => 10 + building.level + extensionCount(building, ["Groot ziekenhuis"]) * 10,
      (building) => building.patients),
    cells: sum(alliance ? 12 : 5, (building) => (alliance ? 10 : 0) +
      extensionCount(building, ["Gevangeniscel", "Extra cel"]) +
      extensionCount(building, ["Grote gevangenis"]) * 10, (building) => building.prisoners),
    schools: catalog.schools.map((school) => ({
      name: school.name,
      ...sum(school.building_id, (building) => 1 + extensionCount(building, ["Extra klaslokaal"]),
        (building) => building.schoolings),
    })),
  };
}

export function getVehicleTypeInfo(typeId: number): { id: number; name: string; description: string } | null {
  const vehicleType = catalog.vehicles.find((v) => v.id === typeId);
  return vehicleType ? { id: vehicleType.id, name: vehicleType.name, description: vehicleType.description } : null;
}

export function equipmentTypeName(type: string): string {
  return equipments.find((item) => item.id === type)?.name ?? `Onbekend type (${type})`;
}
