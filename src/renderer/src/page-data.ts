import { dashboardResources, type DashboardData, type DashboardResourceResult } from "../../shared/contracts";

export const defaultOverviewStatistics = ["vehicles", "buildings", "credits", "coins"] as const;
const overviewStatisticKeys = [...defaultOverviewStatistics, "equipments", "beds", "cells", "schoolings",
  "freeClassrooms", "usedClassrooms"] as const;
export type OverviewStatisticKey = typeof overviewStatisticKeys[number] | `vehicleStatus:${number}` | "vehicleStatus:unknown";

function isOverviewStatisticKey(key: unknown): key is OverviewStatisticKey {
  if (typeof key !== "string") return false;
  if (overviewStatisticKeys.some((known) => known === key)) return true;
  const status = /^vehicleStatus:(unknown|0|[1-9]\d*)$/.exec(key)?.[1];
  return status !== undefined && (status === "unknown" || Number.isSafeInteger(Number(status)));
}

export function parseOverviewStatistics(raw: string): OverviewStatisticKey[] {
  const value: unknown = JSON.parse(raw);
  if (!Array.isArray(value) || !value.every(isOverviewStatisticKey)) {
    throw new Error("De opgeslagen overzichtsinstellingen zijn ongeldig.");
  }
  return [...new Set(value)];
}

export function savePageSettings(updates: Record<string, string>): void {
  const settings = Object.entries(updates).map(([key, value]) => ({ key, value, previous: localStorage.getItem(key) }));
  let saved = 0;
  try {
    for (const { key, value } of settings) {
      localStorage.setItem(key, value);
      saved++;
    }
  } catch (cause) {
    const rollbackErrors: string[] = [];
    for (const { key, previous } of settings.slice(0, saved).reverse()) {
      try {
        if (previous === null) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
      } catch (rollbackCause) {
        rollbackErrors.push(`${key}: ${rollbackCause instanceof Error ? rollbackCause.message : "onbekende fout"}`);
      }
    }
    if (rollbackErrors.length) {
      throw new Error(`${cause instanceof Error ? cause.message : "Opslaan mislukt"}. De vorige instellingen konden niet volledig worden hersteld: ${rollbackErrors.join("; ")}`);
    }
    throw cause;
  }
}

export type VehicleStatusSelection = {
  mode: "include" | "exclude";
  statuses: (number | null)[];
};

export function parseVehicleStatusSelection(raw: string): VehicleStatusSelection {
  const value: unknown = JSON.parse(raw);
  if (typeof value !== "object" || value === null ||
      !("mode" in value) || (value.mode !== "include" && value.mode !== "exclude") ||
      !("statuses" in value) || !Array.isArray(value.statuses) ||
      !value.statuses.every((status: unknown) => status === null ||
        typeof status === "number" && Number.isSafeInteger(status) && status >= 0)) {
    throw new Error("De opgeslagen voertuigstatusfilter is ongeldig.");
  }
  return { mode: value.mode, statuses: [...new Set(value.statuses)] };
}

export function vehicleStatusIncluded(selection: VehicleStatusSelection, status: number | null): boolean {
  return selection.statuses.includes(status) === (selection.mode === "include");
}

export type VehicleBuildingSelection = (number | null)[] | null;

export function parseVehicleBuildingSelection(raw: string): VehicleBuildingSelection {
  const value: unknown = JSON.parse(raw);
  if (value === null) return null;
  if (!Array.isArray(value) || !value.every((id: unknown) =>
    id === null || typeof id === "number" && Number.isSafeInteger(id) && id >= 0)) {
    throw new Error("Het opgeslagen standplaatsfilter is ongeldig.");
  }
  return [...new Set(value)];
}

export function vehicleBuildingIncluded(selection: VehicleBuildingSelection, buildingId: number | undefined): boolean {
  return selection === null || selection.includes(buildingId ?? null);
}

export function read<T>(result: DashboardResourceResult, parse: (data: unknown) => T):
  { ok: true; value: T } | { ok: false; error: string } {
  if (!result.ok) return result;
  try {
    return { ok: true, value: parse(result.data) };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : "De gegevens konden niet worden verwerkt." };
  }
}

export function dashboardSessionStatus(data: DashboardData): "valid" | "invalid" | "unverified" {
  const results = dashboardResources.filter(({ sessionRequired }) => sessionRequired).map(({ key }) => data[key]);
  if (results.some((result) => result.ok)) return "valid";
  return results.some((result) => !result.ok && result.errorCode === "session-invalid") ? "invalid" : "unverified";
}

export function record(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("De gegevens hebben een ongeldig formaat.");
  return data as Record<string, unknown>;
}

export function list(data: unknown): unknown[] {
  if (!Array.isArray(data)) throw new Error("De gegevens bevatten geen lijst.");
  return data;
}

export function accountUsername(result: DashboardResourceResult | undefined): string | null {
  if (!result?.ok || !result.data || typeof result.data !== "object" || Array.isArray(result.data)) return null;
  const account = record(result.data);
  const name = account.user_name ?? account.name;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

export function creditStatistics(data: unknown) {
  const missions = list(data).map((item) => {
    const mission = record(item);
    const additional = record(mission.additional);
    if (typeof mission.average_credits !== "number" || !Number.isFinite(mission.average_credits)) {
      throw new Error("Een missie heeft geen geldige creditwaarde.");
    }
    return { credits: mission.average_credits, alliance: additional.only_alliance_mission === true, planned: additional.guard_mission === true };
  });
  const stats = (items: typeof missions): (string | number)[] => [items.length, items.length ?
    items.reduce((sum, item) => sum + item.credits, 0) / items.length : "Geen missies"];
  return [
    ...stats(missions.filter((mission) => !mission.alliance && !mission.planned)),
    ...stats(missions.filter((mission) => mission.planned)),
    ...stats(missions.filter((mission) => mission.alliance)),
  ];
}
