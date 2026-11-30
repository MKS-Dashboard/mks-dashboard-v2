import { useEffect, useRef, useState, type ReactNode } from "react";
import { recordAppIssue } from "./error-report";
import { DataTable } from "./AccountPages";
import { FavoriteButton } from "./favorites";
import { read, savePageSettings, vehicleBuildingIncluded, vehicleStatusIncluded, type VehicleBuildingSelection, type VehicleStatusSelection } from "./page-data";
import type { DashboardData, DashboardResourceResult } from "../../shared/contracts";
import {
  buildingOverview, buildingTypeName, capacityOverview, capacityStatus, equipmentTypeName, parseBuildings, parseEquipments, parseVehicleUsage, vehicleOverview, vehicleUsage, getVehicleTypeInfo,
  type Building, type Capacity,
} from "./dashboard-model";

const count = (value: number) => value.toLocaleString("nl-NL");

export function Failure({ message }: { message: string }) {
  useEffect(() => { recordAppIssue("Dashboardpagina", message); }, [message]);
  return <div className="notice notice-error" role="alert">{message}</div>;
}

export function Table({ title, headers, rows, tone = "", empty = "Geen gegevens in bezit." }: {
  title: string; headers: string[]; rows: ReactNode[][]; tone?: string; empty?: string;
}) {
  return (
    <section className={`data-panel report-table ${tone}`}>
      <div className="data-toolbar"><h2>{title}</h2></div>
      {rows.length === 0 ? <div className="empty-state">{empty}</div> : (
        <div className="table-scroll"><table>
          <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
          <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, column) =>
            <td key={column}>{typeof cell === "number" ? count(cell) : cell}</td>)}</tr>)}</tbody>
        </table></div>
      )}
    </section>
  );
}

type StatusFilter = {
  statuses: (number | null)[];
  selection: VehicleStatusSelection;
  onChange: (status: number | null, included: boolean) => void;
  onReset: () => void;
};
type VehicleListProps = {
  result: DashboardResourceResult;
  vehicles?: ReturnType<typeof parseVehicleUsage>;
  statusFilter?: StatusFilter;
  buildingFilter?: BuildingFilter;
  filterError?: string;
  onResetFilters?: () => void;
};

type BuildingFilter = {
  options: { id: number | null; name: string; typeName: string }[];
  selection: VehicleBuildingSelection;
  error?: string;
  onChange: (selection: VehicleBuildingSelection) => void;
};

function vehicleFilterDescription(statusFilter?: StatusFilter, buildingFilter?: BuildingFilter): string {
  return [
    statusFilter && (statusFilter.selection.mode === "include" || statusFilter.selection.statuses.length)
      ? "met geselecteerde status" : "",
    buildingFilter && buildingFilter.selection !== null ? "op geselecteerde standplaatsen" : "",
  ].filter(Boolean).join(" ");
}

export function SettingsGroup({ label, description, active, onReset, onClear, children }: {
  label: string; description: string; active: boolean; onReset?: () => void; onClear?: () => void; children: ReactNode;
}) {
  return <details className="vehicle-filter-group" name="vehicle-filters">
    <summary>
      <span className="vehicle-filter-summary">
        <span className="vehicle-filter-label">{label}{active && <span className="vehicle-filter-badge">Aangepast</span>}</span>
        <span className="vehicle-filter-description">{description}</span>
      </span>
    </summary>
    <div className="vehicle-filter-content" role="group" aria-label={label}>
      {children}
      {(onReset || onClear) && <div className="vehicle-filter-actions">
        {onReset && <button type="button" className="button button-secondary" onClick={onReset}>Alles tonen</button>}
        {onClear && <button type="button" className="button button-secondary" onClick={onClear}>Niets selecteren</button>}
      </div>}
    </div>
  </details>;
}

export function SettingsDialog({ title, titleId, open, onClose, onReset, children }: {
  title: string; titleId: string; open: boolean; onClose: () => void; onReset?: () => void; children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialogRef.current?.showModal();
    else dialogRef.current?.close();
  }, [open]);
  return <dialog ref={dialogRef} className="modal-content vehicle-filters-dialog" aria-labelledby={titleId}
    onClose={onClose}
    onKeyDown={(event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.currentTarget.close();
      }
    }}
    onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
    <div className="modal-header">
      <h2 id={titleId}>{title}</h2>
      <button type="button" className="modal-close" aria-label="Sluiten" autoFocus
        onClick={() => dialogRef.current?.close()}>×</button>
    </div>
    <div className="modal-body">{children}</div>
    <div className="modal-footer">
      {onReset && <button type="button" className="button button-secondary" onClick={onReset}>Standaard herstellen</button>}
      <button type="button" className="button-primary" onClick={() => dialogRef.current?.close()}>Sluiten</button>
    </div>
  </dialog>;
}

function VehicleFilters({ statusFilter, buildingFilter, filterError, onResetFilters }: Pick<VehicleListProps, "statusFilter" | "buildingFilter" | "filterError" | "onResetFilters">) {
  const [open, setOpen] = useState(false);
  const activeCount = Number(Boolean(statusFilter &&
    (statusFilter.selection.mode === "include" || statusFilter.selection.statuses.length > 0))) +
    Number(Boolean(buildingFilter && buildingFilter.selection !== null));
  if (!statusFilter && !buildingFilter) return null;
  return <>
    <SettingsButton label="Instellingen voor voertuigen" activeCount={activeCount} onClick={() => setOpen(true)} />
    <SettingsDialog title="Voertuigen filteren" titleId="vehicle-filters-title" open={open} onClose={() => setOpen(false)}
      onReset={onResetFilters}>
      <p>Wijzigingen worden direct toegepast en bewaard.</p>
      {filterError && <Failure message={filterError} />}
      {buildingFilter?.error && <Failure message={buildingFilter.error} />}
      {statusFilter && <VehicleStatusFilter filter={statusFilter} />}
      {buildingFilter && <VehicleBuildingFilter filter={buildingFilter} />}
    </SettingsDialog>
  </>;
}

function VehicleStatusFilter({ filter }: { filter: StatusFilter }) {
  const active = filter.selection.mode === "include" || filter.selection.statuses.length > 0;
  const selectedCount = filter.statuses.filter((status) => vehicleStatusIncluded(filter.selection, status)).length;
  return <SettingsGroup label="Status"
    description={active ? `${count(selectedCount)} van ${count(filter.statuses.length)} geselecteerd` : "Alle statussen"}
    active={active} onReset={filter.onReset}>
    <div className="vehicle-filter-options">
      {filter.statuses.length === 0 ? <p>Geen statussen beschikbaar.</p> : filter.statuses.map((status) =>
        <label className="progress-setting" key={status ?? "unknown"}><span>{vehicleStatusLabel(status)}</span>
          <input type="checkbox" className="settings-toggle" checked={vehicleStatusIncluded(filter.selection, status)}
            onChange={(event) => filter.onChange(status, event.target.checked)} /></label>)}
    </div>
  </SettingsGroup>;
}

function VehicleBuildingFilter({ filter }: { filter: BuildingFilter }) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase("nl");
  const groups = new Map<string, BuildingFilter["options"]>();
  for (const option of filter.options) {
    if (!`${option.name} ${option.id ?? ""} ${option.typeName}`.toLocaleLowerCase("nl").includes(query)) continue;
    const options = groups.get(option.typeName) ?? [];
    options.push(option);
    groups.set(option.typeName, options);
  }
  return <SettingsGroup label="Standplaats"
    description={filter.selection === null ? "Alle standplaatsen" : `${count(filter.selection.length)} van ${count(filter.options.length)} geselecteerd`}
    active={filter.selection !== null} onReset={() => filter.onChange(null)} onClear={() => filter.onChange([])}>
    <input type="search" className="search-input vehicle-building-search" aria-label="Zoeken in standplaatsen"
      placeholder="Zoek standplaats..." value={search} onChange={(event) => setSearch(event.target.value)} />
    <div className="vehicle-filter-options">
      {groups.size === 0 ? <p>Geen standplaatsen gevonden.</p> :
        [...groups].sort(([a], [b]) => a.localeCompare(b, "nl")).map(([typeName, options]) =>
          <details className="vehicle-building-type" key={typeName} open={Boolean(query)}>
            <summary>{typeName} <span>({count(options.length)})</span></summary>
            {options.map(({ id, name }) =>
              <label className="progress-setting" key={id ?? "unknown"}><span>{name}</span>
                <input type="checkbox" className="settings-toggle" checked={vehicleBuildingIncluded(filter.selection, id ?? undefined)}
                  onChange={(event) => {
                    const current = filter.selection ?? filter.options.map((option) => option.id);
                    filter.onChange(event.target.checked ? [...current.filter((item) => item !== id), id] : current.filter((item) => item !== id));
                  }} /></label>)}
          </details>)}
    </div>
  </SettingsGroup>;
}

export function VehiclesSection({ result, buildingsResult, selectedType, gameVersion, selection, onSelectionChange,
  buildingSelection, onBuildingSelectionChange, filterError, onResetFilters, onShowDetails, onBack }: {
  result: DashboardResourceResult;
  buildingsResult: DashboardResourceResult;
  selectedType: number | null;
  gameVersion: "brandweer" | "politie";
  selection: VehicleStatusSelection;
  onSelectionChange: (selection: VehicleStatusSelection) => void;
  buildingSelection: VehicleBuildingSelection;
  onBuildingSelectionChange: (selection: VehicleBuildingSelection) => void;
  filterError?: string;
  onResetFilters: () => void;
  onShowDetails: (id: number) => void;
  onBack: () => void;
}) {
  const parsed = read(result, parseVehicleUsage);
  const buildings = read(buildingsResult, parseBuildings);
  if (!parsed.ok) return <Failure message={parsed.error} />;
  const statuses = [...new Set(parsed.value.map((vehicle) => vehicle.status))]
    .sort((a, b) => a === null ? 1 : b === null ? -1 : a - b);
  const statusFilter: StatusFilter = {
    statuses, selection,
    onChange: (status, included) => {
      const shouldStore = included === (selection.mode === "include");
      onSelectionChange({ ...selection, statuses: shouldStore
        ? [...selection.statuses.filter((item) => item !== status), status]
        : selection.statuses.filter((item) => item !== status) });
    },
    onReset: () => onSelectionChange({ mode: "exclude", statuses: [] }),
  };
  const buildingOptions = new Map<number | null, BuildingFilter["options"][number]>(buildings.ok ? buildings.value.flatMap((building) =>
    building.id === undefined ? [] : [[building.id, {
      id: building.id, name: building.name || `Gebouw ${building.id}`, typeName: buildingTypeName(building),
    }] as const]) : []);
  for (const id of [...parsed.value.map((vehicle) => vehicle.buildingId ?? null), ...(buildingSelection ?? [])]) {
    if (!buildingOptions.has(id)) buildingOptions.set(id, {
      id, name: id === null ? "Standplaats onbekend" : `Gebouw ${id} (naam onbekend)`, typeName: "Gebouwtype onbekend",
    });
  }
  const buildingFilter: BuildingFilter = {
    options: [...buildingOptions.values()]
      .sort((a, b) => a.id === null ? 1 : b.id === null ? -1 : a.name.localeCompare(b.name, "nl", { numeric: true })),
    selection: buildingSelection,
    error: buildings.ok ? undefined : `Gebouwlocaties konden niet worden geladen: ${buildings.error}`,
    onChange: onBuildingSelectionChange,
  };
  return selectedType === null
    ? <VehiclesPage result={result} vehicles={parsed.value} statusFilter={statusFilter} buildingFilter={buildingFilter} filterError={filterError}
        onResetFilters={onResetFilters} onShowDetails={onShowDetails} />
    : <VehicleDetailsPage result={result} vehicles={parsed.value} statusFilter={statusFilter} buildingFilter={buildingFilter} filterError={filterError}
        onResetFilters={onResetFilters} buildingsResult={buildingsResult} vehicleTypeId={selectedType} gameVersion={gameVersion} onBack={onBack} />;
}

export function VehiclesPage({ result, vehicles, statusFilter, buildingFilter, filterError, onResetFilters, onShowDetails }: VehicleListProps & {
  onShowDetails?: (vehicleTypeId: number) => void;
}) {
  const [search, setSearch] = useState("");
  const parsed = vehicles ? { ok: true as const, value: vehicles } : read(result, parseVehicleUsage);
  if (!parsed.ok) return <Failure message={parsed.error} />;
  const overview = vehicleOverview(parsed.value.filter((vehicle) =>
    (!statusFilter || vehicleStatusIncluded(statusFilter.selection, vehicle.status)) &&
    (!buildingFilter || vehicleBuildingIncluded(buildingFilter.selection, vehicle.buildingId))));
  const filterDescription = vehicleFilterDescription(statusFilter, buildingFilter);
  const matches = (name: string, description = "") =>
    `${name} ${description}`.toLocaleLowerCase("nl").includes(search.trim().toLocaleLowerCase("nl"));
  const sections = overview.categories.map((category) => ({
    ...category,
    types: category.types.filter((type) => matches(type.name, type.description)),
    groups: category.groups.filter((group) => matches(group.name, group.description)),
    values: category.values.filter((value) => matches(value.name)),
  })).filter((category) => category.types.length + category.groups.length + category.values.length > 0);
  const unknown = overview.unknown.filter((type) => matches(type.name));
  return (
    <div className="report-page">
      <div className="section-heading">
        <div><h2>Je hebt {count(overview.total)} voertuigen {filterDescription || "in totaal"}.</h2><p>Aantallen per hulpdienst, voertuigtype en groep.</p></div>
        <div className="vehicle-list-controls">
          <input className="search-input" type="search" aria-label="Zoeken in voertuigen" placeholder="Zoek type of groep..."
            value={search} onChange={(event) => setSearch(event.target.value)} />
          <VehicleFilters statusFilter={statusFilter} buildingFilter={buildingFilter} filterError={filterError} onResetFilters={onResetFilters} />
        </div>
      </div>
      {buildingFilter?.error && <Failure message={buildingFilter.error} />}
      {sections.map((category) => <div className="report-category" key={category.category}>
        <Table title={`${category.name} (${count(category.total)})`}
          tone={category.tone} headers={["Afkorting", "Omschrijving", "Aantal", ""]}
          rows={category.types.map((type) => [type.name, type.description, count(type.count), 
            <button key={`details-${type.id}`} className="detail-button" onClick={() => onShowDetails?.(type.id)} 
              title={`Details van ${type.name}`}>Details ›</button>])} />
        {category.groups.length > 0 && <Table title={`${category.name} - voertuiggroepen`} tone={category.tone}
          headers={["Groep", "Voertuigen", "Aantal", ""]}
          rows={category.groups.map((group) => [group.name, group.description, count(group.count), ""])} />}
        {category.values.length > 0 && <Table title={`${category.name} - extra waarden`} tone={category.tone}
          headers={["Waarde", "Aantal"]} rows={category.values.map((value) => [value.name, count(value.count)])} />}
      </div>)}
      {unknown.length > 0 && <Table title="Overige voertuigtypen" headers={["Type", "Aantal"]}
        rows={unknown.map((type) => [type.name, count(type.count)])} />}
      {sections.length === 0 && unknown.length === 0 && <div className="empty-state">Geen voertuigen gevonden.</div>}
    </div>
  );
}

type VehicleUsageSettings = {
  compact: boolean;
  hiddenTypes: number[];
  hiddenStatuses: (number | null)[];
  hiddenCategories: string[];
};

const defaultVehicleUsageSettings: VehicleUsageSettings = {
  compact: false, hiddenTypes: [], hiddenStatuses: [], hiddenCategories: [],
};
const vehicleStatusColors = ["#6b7280", "#2e9c67", "#2673b8", "#e09819", "#d72d35",
  "#8a55aa", "#57657a", "#b65178", "#008d90", "#99621f"];
const vehicleStatusColor = (status: number | null) =>
  status === null ? "#9aa5b1" : vehicleStatusColors[status % vehicleStatusColors.length];
export const vehicleStatusNames: Record<number, string> = {
  1: "Uitgerukt",
  2: "Ter Plaatse",
  3: "Vervoer",
  4: "Beschikbaar",
  5: "Op Post",
  6: "Niet beschikbaar",
  7: "Spraakaanvraag",
  9: "Wachtend op transport",
};
export const vehicleStatusLabel = (status: number | null) =>
  status === null ? "Status onbekend" : vehicleStatusNames[status] ?? `Status ${status}`;

export function SettingsButton({ label, onClick, activeCount = 0 }: { label: string; onClick: () => void; activeCount?: number }) {
  const description = `${label}${activeCount > 0 ? ` (${activeCount} actief)` : ""}`;
  return <button type="button" className="settings-button" title={description} onClick={onClick} aria-label={description} aria-haspopup="dialog">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 1 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    </svg>
    {activeCount > 0 && <span className="settings-active-count" aria-hidden="true">{activeCount}</span>}
  </button>;
}

function VehicleUsageSettingsModal({ settings, types, onChange, error, onClose }: {
  settings: VehicleUsageSettings;
  types: ReturnType<typeof vehicleUsage>;
  onChange: (settings: VehicleUsageSettings) => void;
  error: string;
  onClose: () => void;
}) {
  const [typeSearch, setTypeSearch] = useState("");
  const categories = [...new Set(types.flatMap((type) => type.categories))].sort((a, b) => a.localeCompare(b, "nl"));
  const statuses = [...new Set(types.flatMap((type) => type.statuses.map((item) => item.status)))]
    .sort((a, b) => a === null ? 1 : b === null ? -1 : a - b);
  const toggle = <T,>(hidden: T[], value: T, shown: boolean): T[] =>
    shown ? hidden.filter((item) => item !== value) : [...hidden, value];
  return <SettingsDialog title="Instellingen voertuiggebruik" titleId="vehicle-usage-settings-title" open onClose={onClose}
    onReset={() => onChange(defaultVehicleUsageSettings)}>
    <p>Kies welke hulpdiensten, statussen en voertuigtypen worden weergegeven.</p>
    {error && <Failure message={error} />}
    <SettingsGroup label="Hulpdiensten" active={settings.hiddenCategories.length > 0}
      description={`${count(categories.filter((category) => !settings.hiddenCategories.includes(category)).length)} van ${count(categories.length)} geselecteerd`}
      onReset={() => onChange({ ...settings, hiddenCategories: [] })}>
      <div className="vehicle-filter-options">
        {categories.map((category) => <label className="progress-setting" key={category}><span>{category}</span>
          <input type="checkbox" className="settings-toggle" checked={!settings.hiddenCategories.includes(category)}
            onChange={(event) => onChange({ ...settings, hiddenCategories: toggle(settings.hiddenCategories, category, event.target.checked) })} /></label>)}
      </div>
    </SettingsGroup>
    <SettingsGroup label="Statussen" active={settings.hiddenStatuses.length > 0}
      description={`${count(statuses.filter((status) => !settings.hiddenStatuses.includes(status)).length)} van ${count(statuses.length)} geselecteerd`}
      onReset={() => onChange({ ...settings, hiddenStatuses: [] })}>
      <div className="vehicle-filter-options">
        {statuses.map((status) => <label className="progress-setting" key={status ?? "unknown"}><span>{vehicleStatusLabel(status)}</span>
          <input type="checkbox" className="settings-toggle" checked={!settings.hiddenStatuses.includes(status)}
            onChange={(event) => onChange({ ...settings, hiddenStatuses: toggle(settings.hiddenStatuses, status, event.target.checked) })} /></label>)}
      </div>
    </SettingsGroup>
    <SettingsGroup label="Voertuigtypen" active={settings.hiddenTypes.length > 0}
      description={`${count(types.filter((type) => !settings.hiddenTypes.includes(type.id)).length)} van ${count(types.length)} geselecteerd`}
      onReset={() => onChange({ ...settings, hiddenTypes: [] })}>
      <input className="search-input vehicle-settings-search" type="search" aria-label="Zoeken in voertuigtypen"
        placeholder="Zoek voertuigtype..." value={typeSearch} onChange={(event) => setTypeSearch(event.target.value)} />
      <div className="vehicle-filter-options">
        {types.filter((type) => type.name.toLocaleLowerCase("nl").includes(typeSearch.trim().toLocaleLowerCase("nl"))).map((type) =>
          <label className="progress-setting" key={type.id}><span>{type.name}</span>
            <input type="checkbox" className="settings-toggle" checked={!settings.hiddenTypes.includes(type.id)}
              onChange={(event) => onChange({ ...settings, hiddenTypes: toggle(settings.hiddenTypes, type.id, event.target.checked) })} /></label>)}
      </div>
    </SettingsGroup>
  </SettingsDialog>;
}

export function VehicleUsagePage({ result, onSelectStatus }: {
  result: DashboardResourceResult;
  onSelectStatus: (type: number, status: number | null) => void;
}) {
  const [search, setSearch] = useState("");
  const [settings, setSettings] = useState<VehicleUsageSettings>(defaultVehicleUsageSettings);
  const [settingsError, setSettingsError] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("mks-vehicle-usage-settings");
      if (saved === null) return;
      const value: unknown = JSON.parse(saved);
      if (typeof value !== "object" || value === null ||
          !("compact" in value) || typeof value.compact !== "boolean" ||
          !("hiddenTypes" in value) || !Array.isArray(value.hiddenTypes) ||
          !value.hiddenTypes.every((id: unknown) => typeof id === "number" && Number.isSafeInteger(id) && id >= 0) ||
          !("hiddenStatuses" in value) || !Array.isArray(value.hiddenStatuses) ||
          !value.hiddenStatuses.every((status: unknown) => status === null || typeof status === "number" && Number.isSafeInteger(status) && status >= 0) ||
          !("hiddenCategories" in value) || !Array.isArray(value.hiddenCategories) ||
          !value.hiddenCategories.every((category: unknown) => typeof category === "string" && category.length > 0)) {
        throw new Error("De opgeslagen instellingen voor voertuiggebruik zijn ongeldig.");
      }
      setSettings({ compact: value.compact, hiddenTypes: value.hiddenTypes,
        hiddenStatuses: value.hiddenStatuses, hiddenCategories: value.hiddenCategories });
    } catch (cause) {
      setSettingsError(cause instanceof Error ? cause.message : "De instellingen voor voertuiggebruik konden niet worden geladen.");
    }
  }, []);
  function changeSettings(updated: VehicleUsageSettings) {
    try {
      localStorage.setItem("mks-vehicle-usage-settings", JSON.stringify(updated));
      setSettings(updated);
      setSettingsError("");
    } catch (cause) {
      setSettingsError(cause instanceof Error ? cause.message : "De instellingen voor voertuiggebruik konden niet worden opgeslagen.");
    }
  }
  const parsed = read(result, parseVehicleUsage);
  if (!parsed.ok) return <Failure message={parsed.error} />;
  const allTypes = vehicleUsage(parsed.value);
  const types = allTypes.filter((type) => !settings.hiddenTypes.includes(type.id) &&
    type.categories.some((category) => !settings.hiddenCategories.includes(category)) &&
    type.name.toLocaleLowerCase("nl").includes(search.trim().toLocaleLowerCase("nl")))
    .map((type) => {
      const statuses = type.statuses.filter((item) => !settings.hiddenStatuses.includes(item.status));
      return { ...type, statuses, visibleTotal: statuses.reduce((sum, item) => sum + item.count, 0) };
    }).filter((type) => type.visibleTotal > 0);
  return <div className="report-page">
    <div className="section-heading vehicle-usage-heading">
      <div><h2>Voertuiggebruik</h2><p>Verdeling van voertuigen per type en zichtbare status.</p></div>
      <div className="progress-controls vehicle-usage-controls">
        <input className="search-input" type="search" aria-label="Zoeken in voertuiggebruik" placeholder="Zoek voertuigtype..."
          value={search} onChange={(event) => setSearch(event.target.value)} />
        <div className="progress-controls vehicle-usage-view-controls">
          <div className="progress-view-toggle" role="group" aria-label="Voertuiggebruik weergave">
            <button type="button" aria-pressed={!settings.compact} onClick={() => changeSettings({ ...settings, compact: false })}>Normaal</button>
            <button type="button" aria-pressed={settings.compact} onClick={() => changeSettings({ ...settings, compact: true })}>Compact</button>
          </div>
          <SettingsButton label="Instellingen voor voertuiggebruik" onClick={() => setShowSettings(true)}
            activeCount={[settings.hiddenCategories, settings.hiddenStatuses, settings.hiddenTypes].filter((items) => items.length > 0).length} />
        </div>
      </div>
    </div>
    {showSettings
      ? <VehicleUsageSettingsModal settings={settings} types={allTypes} onChange={changeSettings} error={settingsError} onClose={() => setShowSettings(false)} />
      : settingsError && <Failure message={settingsError} />}
    {types.length === 0 ? <div className="empty-state">{parsed.value.length === 0 ? "Geen voertuigen in bezit." : "Geen voertuigtypen gevonden voor de huidige selectie."}</div> :
      <div className={settings.compact ? "compact-capacity-grid" : "vehicle-usage-list"}>{types.map((type) => {
        const description = `${type.name}: ${type.statuses.map((item) => `${vehicleStatusLabel(item.status)}: ${count(item.count)}`).join(", ")}`;
        let offset = 0;
        return <section className={`data-panel ${settings.compact ? "compact-capacity-panel vehicle-usage-compact" : "capacity-panel"}`} key={type.id}>
        <div className="capacity-label"><strong>{type.name}</strong><span>{count(type.visibleTotal)}
          {type.visibleTotal !== type.total && ` van ${count(type.total)}`} {type.total === 1 ? "voertuig" : "voertuigen"}</span></div>
        {settings.compact
          ? <div className="capacity-circle vehicle-usage-circle" role="group" aria-label={description}>
              <svg viewBox="0 0 76 76" role="group" aria-label={`Statusverdeling ${type.name}`}>
                {type.statuses.map((item) => {
                  const start = offset;
                  const percentage = item.count / type.visibleTotal * 100;
                  offset += percentage;
                  return <circle key={item.status ?? "unknown"} cx="38" cy="38" r="33.5" fill="none"
                    stroke={vehicleStatusColor(item.status)} strokeWidth="9" pathLength="100"
                    strokeDasharray={`${percentage} ${100 - percentage}`} strokeDashoffset={-start}
                    role="button" tabIndex={0} aria-label={`${type.name}: ${vehicleStatusLabel(item.status)}: ${count(item.count)}`}
                    onClick={() => onSelectStatus(type.id, item.status)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelectStatus(type.id, item.status);
                      }
                    }} />;
                })}
              </svg>
              <span>{count(type.visibleTotal)}</span>
            </div>
          : <div className="vehicle-usage-track" role="group" aria-label={description}>
              {type.statuses.map((item) => <button type="button" key={item.status ?? "unknown"} className="vehicle-usage-segment"
                aria-label={`${type.name}: ${vehicleStatusLabel(item.status)}: ${count(item.count)}`}
                onClick={() => onSelectStatus(type.id, item.status)}
                style={{ width: `${item.count / type.visibleTotal * 100}%`, backgroundColor: vehicleStatusColor(item.status) }} />)}
            </div>}
        <div className="vehicle-usage-legend">
          {type.statuses.map((item) => <button type="button" key={item.status ?? "unknown"}
            aria-label={`${type.name}: ${vehicleStatusLabel(item.status)}: ${count(item.count)}`}
            onClick={() => onSelectStatus(type.id, item.status)}>
            <span className="vehicle-usage-swatch" aria-hidden="true" style={{ backgroundColor: vehicleStatusColor(item.status) }} />
            {vehicleStatusLabel(item.status)}: {count(item.count)}
          </button>)}
        </div>
      </section>; })}</div>}
  </div>;
}

export function VehicleDetailsPage({ result, vehicles: allVehicles, statusFilter, buildingFilter, filterError, onResetFilters, buildingsResult, vehicleTypeId, gameVersion = "brandweer", onBack }: VehicleListProps & {
  buildingsResult: DashboardResourceResult;
  vehicleTypeId: number;
  gameVersion?: "brandweer" | "politie";
  onBack?: () => void;
}) {
  const parsed = allVehicles ? { ok: true as const, value: allVehicles } : read(result, parseVehicleUsage);
  const buildingsParsed = read(buildingsResult, parseBuildings);
  
  if (!parsed.ok) return <Failure message={parsed.error} />;
  
  const vehicles = parsed.value.filter((v) => v.type === vehicleTypeId &&
    (!statusFilter || vehicleStatusIncluded(statusFilter.selection, v.status)) &&
    (!buildingFilter || vehicleBuildingIncluded(buildingFilter.selection, v.buildingId)));
  const filterDescription = vehicleFilterDescription(statusFilter, buildingFilter);
  const vehicleInfo = getVehicleTypeInfo(vehicleTypeId);
  
  const buildingMap = new Map<number, string>();
  if (buildingsParsed.ok) {
    buildingsParsed.value.forEach((building) => {
      if (building.id !== undefined && building.name) {
        buildingMap.set(building.id, building.name);
      }
    });
  }

  const getVehicleUrl = (vehicleId: number | undefined) => {
    if (vehicleId === undefined) return undefined;
    const baseUrl = gameVersion === "politie" ? "https://politie.meldkamerspel.com" : "https://meldkamerspel.com";
    return `${baseUrl}/vehicles/${vehicleId}`;
  };

  return (
    <div className="report-page">
      <div className="section-heading">
        <div>
          <h2>{vehicleInfo?.name || `Voertuigen van type ${vehicleTypeId}`}</h2>
          <p>Je hebt {count(vehicles.length)} voertuigen van dit type{filterDescription ? ` ${filterDescription}` : ""}.</p>
        </div>
        <div className="vehicle-list-controls">
          <VehicleFilters statusFilter={statusFilter} buildingFilter={buildingFilter} filterError={filterError} onResetFilters={onResetFilters} />
          {onBack && <button className="back-button" onClick={onBack}>Terug naar overzicht</button>}
        </div>
      </div>
      {!buildingsParsed.ok && <Failure message={`Gebouwlocaties konden niet worden geladen: ${buildingsParsed.error}`} />}
      <DataTable title="Voertuigen"
        headers={["ID", "Naam", "Type", "Gebouw", "Status"]} linkColumn={0} separateLinkButton rawColumns={[0]}
        rows={vehicles.map((vehicle) => {
          return { url: getVehicleUrl(vehicle.id), cells: [
            vehicle.id ?? "—",
            vehicle.name || vehicleInfo?.name || `Type ${vehicle.type}`,
            vehicleInfo?.name || `Type ${vehicle.type}`,
            vehicle.buildingId === undefined ? "Niet beschikbaar" :
              buildingMap.get(vehicle.buildingId) || `Gebouw ${vehicle.buildingId}`,
            vehicleStatusLabel(vehicle.status),
          ] };
        })} />
    </div>
  );
}

export function BuildingInventoryPage({ building, vehiclesResult, equipmentsResult, gameVersion = "brandweer",
  onShowVehicleDetails, onShowEquipmentDetails, onBack, favorite = false, onToggleFavorite }: {
  building: Building;
  vehiclesResult: DashboardResourceResult;
  equipmentsResult: DashboardResourceResult;
  gameVersion?: "brandweer" | "politie";
  onShowVehicleDetails?: (type: number) => void;
  onShowEquipmentDetails?: (type: string) => void;
  onBack: () => void;
  favorite?: boolean;
  onToggleFavorite?: () => void;
}) {
  const vehicles = read(vehiclesResult, parseVehicleUsage);
  const equipments = read(equipmentsResult, parseEquipments);
  const vehicleNames = new Map(vehicles.ok ? vehicles.value.map((vehicle) => [vehicle.id,
    vehicle.name || getVehicleTypeInfo(vehicle.type)?.name || `Type ${vehicle.type}`]) : []);
  const vehicleName = (id: number | null) => id === null ? "Niet gekoppeld" : vehicleNames.get(id) || `Voertuig ${id}`;
  const baseUrl = gameVersion === "politie" ? "https://politie.meldkamerspel.com" : "https://meldkamerspel.com";
  return <div className="report-page">
    <div className="section-heading">
      <div><h2>{building.name || (building.id === undefined ? "Gebouwdetails" : `Gebouw ${building.id}`)}</h2><p>Voertuigen en equipment met dit gebouw als standplaats of opslaglocatie.</p></div>
      <div className="vehicle-list-controls">
        {onToggleFavorite && building.id !== undefined && <FavoriteButton
          name={building.name || `Gebouw ${building.id}`} selected={favorite} onClick={onToggleFavorite} />}
        <button className="back-button" onClick={onBack}>Terug naar overzicht</button>
      </div>
    </div>
    {building.id === undefined ? <Failure message="Dit gebouw heeft geen ID; gekoppelde voertuigen en equipment kunnen niet worden bepaald." /> : <>
      {vehicles.ok ? <DataTable title="Voertuigen bij dit gebouw" headers={["ID", "Naam", "Type", "Status"]}
        linkColumn={0} separateLinkButton rawColumns={[0]} empty="Geen voertuigen aan dit gebouw gekoppeld."
        rows={vehicles.value.filter((vehicle) => vehicle.buildingId === building.id).map((vehicle) => ({
          cells: [vehicle.id ?? "—", vehicle.name || getVehicleTypeInfo(vehicle.type)?.name || `Type ${vehicle.type}`,
            getVehicleTypeInfo(vehicle.type)?.name || `Type ${vehicle.type}`, vehicleStatusLabel(vehicle.status)],
          url: vehicle.id === undefined ? undefined : `${baseUrl}/vehicles/${vehicle.id}`,
          onDetails: onShowVehicleDetails ? () => onShowVehicleDetails(vehicle.type) : undefined,
        }))} /> : <Failure message={`Voertuigen konden niet worden geladen: ${vehicles.error}`} />}
      {equipments.ok ? <>
        {!vehicles.ok && <p>Voertuignamen bij equipment zijn niet beschikbaar; voertuig-ID's worden getoond.</p>}
        <DataTable title="Equipment bij dit gebouw" headers={["ID", "Naam", "Type", "In voertuig", "Toegewezen voertuig", "Grootte"]}
          rawColumns={[0]} empty="Geen equipment aan dit gebouw gekoppeld."
          rows={equipments.value.filter((item) => item.buildingId === building.id).map((item) => ({
            cells: [item.id, item.name || equipmentTypeName(item.type), equipmentTypeName(item.type),
              vehicleName(item.vehicleId), vehicleName(item.assignedVehicleId), item.size],
            onDetails: onShowEquipmentDetails ? () => onShowEquipmentDetails(item.type) : undefined,
          }))} />
      </> : <Failure message={`Equipment kon niet worden geladen: ${equipments.error}`} />}
    </>}
  </div>;
}

export function BuildingLocationsPage({ result, vehiclesResult, equipmentsResult, gameVersion,
  onShowVehicleDetails, onShowEquipmentDetails, selectedBuildingId: controlledId, onSelectBuilding,
  favoriteBuildingIds = [], onToggleFavorite }: {
  result: DashboardResourceResult;
  vehiclesResult: DashboardResourceResult;
  equipmentsResult: DashboardResourceResult;
  gameVersion?: "brandweer" | "politie";
  onShowVehicleDetails?: (type: number) => void;
  onShowEquipmentDetails?: (type: string) => void;
  selectedBuildingId?: number | null;
  onSelectBuilding?: (id: number | null) => void;
  favoriteBuildingIds?: number[];
  onToggleFavorite?: (building: Building) => void;
}) {
  const [localBuildingId, setLocalBuildingId] = useState<number | null>(null);
  const selectedBuildingId = controlledId === undefined ? localBuildingId : controlledId;
  const selectBuilding = onSelectBuilding ?? setLocalBuildingId;
  const parsed = read(result, parseBuildings);
  if (!parsed.ok) return <Failure message={parsed.error} />;
  if (selectedBuildingId !== null) {
    const building = parsed.value.find((item) => item.id === selectedBuildingId);
    if (!building) return <div className="report-page">
      <button className="back-button" onClick={() => selectBuilding(null)}>Terug naar overzicht</button>
      <Failure message="Dit gebouw is niet meer beschikbaar in de opgehaalde gegevens." />
    </div>;
    return <BuildingInventoryPage key={selectedBuildingId} building={building}
      vehiclesResult={vehiclesResult} equipmentsResult={equipmentsResult}
      gameVersion={gameVersion} onShowVehicleDetails={onShowVehicleDetails} onShowEquipmentDetails={onShowEquipmentDetails}
      favorite={favoriteBuildingIds.includes(selectedBuildingId)}
      onToggleFavorite={onToggleFavorite ? () => onToggleFavorite(building) : undefined}
      onBack={() => selectBuilding(null)} />;
  }
  return <div className="report-page">
    <p>Kies een gebouw om de voertuigen en het equipment op deze locatie te bekijken.</p>
    <DataTable title="Gebouwlocaties" headers={["Naam", "ID"]} rawColumns={[1]} actionsLabel="Favoriet"
      empty="Geen gebouwen in bezit."
      rows={parsed.value.map((building) => {
        const id = building.id;
        return {
          cells: [building.name || (id === undefined ? "Naam niet beschikbaar" : `Gebouw ${id}`), id ?? "Niet beschikbaar"],
          actions: id !== undefined && onToggleFavorite ? <FavoriteButton name={building.name || `Gebouw ${id}`}
            selected={favoriteBuildingIds.includes(id)} onClick={() => onToggleFavorite(building)} /> : undefined,
          onDetails: id === undefined ? undefined : () => selectBuilding(id),
        };
      })} />
  </div>;
}

export function BuildingsPage({ result, alliance = false }: { result: DashboardResourceResult; alliance?: boolean }) {
  const [search, setSearch] = useState("");
  const parsed = read(result, parseBuildings);
  if (!parsed.ok) return <Failure message={parsed.error} />;
  const overview = buildingOverview(parsed.value);
  const matches = (name: string) => name.toLocaleLowerCase("nl").includes(search.trim().toLocaleLowerCase("nl"));
  return <div className="report-page">
    <div className="section-heading">
      <div><h2>{alliance ? "Teamgebouwen" : "Gebouwen"}</h2><p>Fysieke locaties en technische aantallen volgens de webapp.</p></div>
      <input className="search-input" type="search" aria-label="Zoeken in gebouwen" placeholder="Zoek type of uitbreiding..."
        value={search} onChange={(event) => setSearch(event.target.value)} />
    </div>
    <Table title={`Gebouwen (Technisch: ${count(overview.technical)} / Fysiek: ${count(overview.physical)})`}
      headers={["Type", "Aantal fysiek", "Aantal technisch"]}
      rows={overview.types.filter((type) => matches(type.name)).map((type) => [type.name, count(type.physical), count(type.technical)])} />
    <Table title={`Uitbreidingen (${count(overview.extensions.reduce((sum, row) => sum + row.count, 0))})`}
      headers={["Type", "Aantal", "Actief / Inactief", "Status onbekend"]}
      rows={overview.extensions.filter((row) => matches(row.name)).map((row) =>
        [row.name, count(row.count), `${count(row.active)} / ${count(row.inactive)}`, count(row.pending)])} />
    <Table title="Specialisaties" headers={["Type", "Aantal"]}
      rows={overview.specializations.filter((row) => matches(row.name)).map((row) => [row.name, count(row.count)])} />
  </div>;
}

type ProgressIncludes = {
  beds: boolean;
  cells: boolean;
  ownSchools: boolean;
  teamSchools: boolean;
  hideEmpty: boolean;
};

const defaultProgressIncludes: ProgressIncludes = {
  beds: true, cells: true, ownSchools: true, teamSchools: true, hideEmpty: false,
};

function ProgressSettingsModal({ includes, onChange, onReset, error, onClose }: {
  includes: ProgressIncludes;
  onChange: (key: keyof ProgressIncludes, value: boolean) => void;
  onReset: () => void;
  error: string;
  onClose: () => void;
}) {
  return <SettingsDialog title="Instellingen Progressdata" titleId="progress-settings-title" open onClose={onClose} onReset={onReset}>
    <p>Kies welke diagrammen worden weergegeven.</p>
    {error && <Failure message={error} />}
    <SettingsGroup label="Weergave" active={includes.hideEmpty}
      description={includes.hideEmpty ? "Lege diagrammen verborgen" : "Alle diagrammen"}>
      <label className="progress-setting"><span>Lege diagrammen verbergen</span>
        <input className="settings-toggle" type="checkbox" checked={includes.hideEmpty}
          onChange={(event) => onChange("hideEmpty", event.target.checked)} /></label>
      <p className="setting-description">Verbergt diagrammen zonder capaciteit en bezetting.</p>
    </SettingsGroup>
    <SettingsGroup label="Resourcegebruik" active={!includes.beds || !includes.cells}
      description={`${Number(includes.beds) + Number(includes.cells)} van 2 geselecteerd`}>
      <label className="progress-setting"><span>Ziekenhuisbedden</span>
        <input className="settings-toggle" type="checkbox" checked={includes.beds}
          onChange={(event) => onChange("beds", event.target.checked)} /></label>
      <label className="progress-setting"><span>Cellen</span>
        <input className="settings-toggle" type="checkbox" checked={includes.cells}
          onChange={(event) => onChange("cells", event.target.checked)} /></label>
    </SettingsGroup>
    <SettingsGroup label="Scholen" active={!includes.ownSchools || !includes.teamSchools}
      description={`${Number(includes.ownSchools) + Number(includes.teamSchools)} van 2 geselecteerd`}>
      <label className="progress-setting"><span>Eigen</span>
        <input className="settings-toggle" type="checkbox" checked={includes.ownSchools}
          onChange={(event) => onChange("ownSchools", event.target.checked)} /></label>
      <label className="progress-setting"><span>Team</span>
        <input className="settings-toggle" type="checkbox" checked={includes.teamSchools}
          onChange={(event) => onChange("teamSchools", event.target.checked)} /></label>
    </SettingsGroup>
  </SettingsDialog>;
}

export function ProgressPage({ data }: { data: DashboardData }) {
  const [compact, setCompact] = useState(false);
  const [viewError, setViewError] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [includes, setIncludes] = useState<ProgressIncludes>(defaultProgressIncludes);
  const [includesError, setIncludesError] = useState("");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("mks-progress-view");
      if (saved !== null && saved !== "normal" && saved !== "compact") {
        throw new Error("De opgeslagen Progressdata-weergave is ongeldig.");
      }
      setCompact(saved === "compact");
    } catch (cause) {
      setViewError(cause instanceof Error ? cause.message : "De Progressdata-weergave kon niet worden geladen.");
    }
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("mks-progress-includes");
      if (saved === null) return;
      const value: unknown = JSON.parse(saved);
      if (typeof value !== "object" || value === null ||
          !("beds" in value) || typeof value.beds !== "boolean" ||
          !("cells" in value) || typeof value.cells !== "boolean" ||
          !("ownSchools" in value) || typeof value.ownSchools !== "boolean" ||
          !("teamSchools" in value) || typeof value.teamSchools !== "boolean" ||
          ("hideEmpty" in value && typeof value.hideEmpty !== "boolean")) {
        throw new Error("De opgeslagen diagraminstellingen zijn ongeldig.");
      }
      setIncludes({
        beds: value.beds, cells: value.cells, ownSchools: value.ownSchools, teamSchools: value.teamSchools,
        hideEmpty: "hideEmpty" in value && typeof value.hideEmpty === "boolean" ? value.hideEmpty : false,
      });
    } catch (cause) {
      setIncludesError(cause instanceof Error ? cause.message : "De diagraminstellingen konden niet worden geladen.");
    }
  }, []);

  function changeIncludes(key: keyof ProgressIncludes, value: boolean): void {
    const updated = { ...includes, [key]: value };
    try {
      localStorage.setItem("mks-progress-includes", JSON.stringify(updated));
      setIncludes(updated);
      setIncludesError("");
    } catch (cause) {
      setIncludesError(cause instanceof Error ? cause.message : "De diagraminstellingen konden niet worden opgeslagen.");
    }
  }

  function changeView(value: boolean): void {
    try {
      localStorage.setItem("mks-progress-view", value ? "compact" : "normal");
      setCompact(value);
      setViewError("");
    } catch (cause) {
      setViewError(cause instanceof Error ? cause.message : "De Progressdata-weergave kon niet worden opgeslagen.");
    }
  }
  function resetSettings(): void {
    try {
      savePageSettings({
        "mks-progress-includes": JSON.stringify(defaultProgressIncludes),
        "mks-progress-view": "normal",
      });
      setIncludes(defaultProgressIncludes);
      setCompact(false);
      setIncludesError("");
      setViewError("");
    } catch (cause) {
      setIncludesError(cause instanceof Error ? cause.message : "De standaardinstellingen voor Progressdata konden niet worden opgeslagen.");
    }
  }
  const own = read(data.buildings, parseBuildings);
  const alliance = read(data.allianceBuildings, parseBuildings);
  const ownCapacity = own.ok ? capacityOverview(own.value) : null;
  const teamCapacity = alliance.ok ? capacityOverview(alliance.value, true) : null;
  const visible = (capacity: Capacity | undefined) =>
    capacity && (!includes.hideEmpty || capacity.total !== 0 || capacity.used !== 0) ? capacity : undefined;
  const resources = [
    ...(includes.beds ? [{ name: "Ziekenhuisbedden", own: visible(ownCapacity?.beds), team: visible(teamCapacity?.beds), occupancyWarnings: true }] : []),
    ...(includes.cells ? [{ name: "Cellen", own: visible(ownCapacity?.cells), team: visible(teamCapacity?.cells), occupancyWarnings: true }] : []),
  ].filter((item) => !includes.hideEmpty || item.own || item.team);
  const schools = ((includes.ownSchools || includes.teamSchools) ? (ownCapacity?.schools ?? teamCapacity?.schools ?? []) : [])
    .map((school, index) => ({
      name: school.name,
      occupancyWarnings: false,
      own: includes.ownSchools ? visible(ownCapacity?.schools[index]) : undefined,
      team: includes.teamSchools ? visible(teamCapacity?.schools[index]) : undefined,
    })).filter((item) => !includes.hideEmpty || item.own || item.team);
  return <div className="report-page">
    <div className="section-heading"><div><h2>Progressdata</h2><p>Bezetting van ziekenhuisbedden, cellen en klaslokalen.</p></div>
      <div className="progress-controls">
        <div className="progress-view-toggle" role="group" aria-label="Progressdata weergave">
          <button type="button" aria-pressed={!compact} onClick={() => changeView(false)}>Normaal</button>
          <button type="button" aria-pressed={compact} onClick={() => changeView(true)}>Compact</button>
        </div>
        <SettingsButton label="Instellingen voor Progressdata" onClick={() => setShowSettings(true)}
          activeCount={[includes.hideEmpty, !includes.beds || !includes.cells, !includes.ownSchools || !includes.teamSchools].filter(Boolean).length} />
      </div>
      {viewError && <Failure message={viewError} />}
    </div>
    {showSettings
      ? <ProgressSettingsModal includes={includes} onChange={changeIncludes} onReset={resetSettings}
          error={[includesError, viewError].filter(Boolean).join(" ")} onClose={() => setShowSettings(false)} />
      : includesError && <Failure message={includesError} />}
    {!own.ok && <Failure message={`Eigen gebouwen: ${own.error}`} />}
    {!alliance.ok && <Failure message={`Teamgebouwen: ${alliance.error}`} />}
    {includes.hideEmpty && resources.length === 0 && schools.length === 0 &&
      <div className="empty-state">Geen diagrammen om weer te geven.</div>}
    {compact ? <div className="compact-capacity-grid">
      {[...resources, ...schools].map((item) => <section className="data-panel compact-capacity-panel" key={item.name}>
        <h3>{item.name}</h3>
        <div className="compact-capacity-pair">
          {item.own && <CapacityCircle label="Eigen" capacity={item.own} occupancyWarnings={item.occupancyWarnings} />}
          {item.team && <CapacityCircle label="Team" capacity={item.team} occupancyWarnings={item.occupancyWarnings} />}
        </div>
      </section>)}
    </div> : <>
    {resources.map((item) => <section className="data-panel capacity-panel" key={item.name}><h2>{item.name}</h2>
      {item.own && <CapacityBar label="Eigen" capacity={item.own} occupancyWarnings />}
      {item.team && <CapacityBar label="Team" capacity={item.team} occupancyWarnings />}
    </section>)}
    {(includes.hideEmpty ? schools.length > 0 : includes.ownSchools || includes.teamSchools) &&
      <div className="section-heading"><h2>Scholen</h2></div>}
    {schools.map((item) => <section className="data-panel capacity-panel" key={item.name}><h2>{item.name}</h2>
      {item.own && <CapacityBar label="Eigen" capacity={item.own} />}
      {item.team && <CapacityBar label="Team" capacity={item.team} />}
    </section>)}
    </>}
  </div>;
}

function CapacityStatusLabel({ capacity }: { capacity: Capacity }) {
  const status = capacityStatus(capacity);
  return <span className={`capacity-status${status.tone ? ` capacity-status-${status.tone}` : ""}`}>{status.label}</span>;
}

function CapacityBar({ label, capacity, occupancyWarnings = false }: { label: string; capacity: Capacity; occupancyWarnings?: boolean }) {
  const percentage = capacity.total === 0 ? 0 : capacity.used / capacity.total * 100;
  const free = Math.max(0, capacity.total - capacity.used);
  return <div className="capacity-row">
    <div className="capacity-label"><strong>{label}</strong>
      <span>{capacity.total === 0 ? "Geen capaciteit" : `${percentage.toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}% in gebruik`}</span></div>
    <div className={`capacity-track ${capacity.total === 0 ? "capacity-empty" : ""}`} role="meter" aria-label={`${label}: ${count(capacity.used)} in gebruik van ${count(capacity.total)}`}
      aria-valuemin={0} aria-valuemax={Math.max(1, capacity.total)} aria-valuenow={Math.min(capacity.used, Math.max(1, capacity.total))}>
      <div className="capacity-used" style={{ width: `${Math.min(100, percentage)}%` }} />
    </div>
    <div className="capacity-legend"><span>In gebruik: {count(capacity.used)}</span><span>Vrij: {count(free)} / Totaal: {count(capacity.total)}</span></div>
    {occupancyWarnings && <CapacityStatusLabel capacity={capacity} />}
    {capacity.used > capacity.total && <Failure message="De API meldt meer bezetting dan berekende capaciteit." />}
  </div>;
}

export function CapacityCircle({ label, capacity, occupancyWarnings = false }: { label: string; capacity: Capacity; occupancyWarnings?: boolean }) {
  const percentage = capacity.total === 0 ? 0 : capacity.used / capacity.total * 100;
  const displayed = percentage.toLocaleString("nl-NL", { maximumFractionDigits: 1 });
  const free = Math.max(0, capacity.total - capacity.used);
  return <div className="capacity-circle-item">
    <strong>{label}</strong>
    <div className="capacity-circle" role="meter"
      aria-label={`${label}: ${count(capacity.used)} in gebruik van ${count(capacity.total)}`}
      aria-valuemin={0} aria-valuemax={Math.max(1, capacity.total)}
      aria-valuenow={Math.min(capacity.used, Math.max(1, capacity.total))}
      style={{ background: capacity.total === 0 ? "#e9edf3" :
        `conic-gradient(#d72d35 ${Math.min(100, percentage)}%, #2e9c67 0)` }}>
      <span>{capacity.total === 0 ? "-" : `${displayed}%`}</span>
    </div>
    <div className="capacity-circle-counts">
      <span>In gebruik: <b>{count(capacity.used)}</b></span>
      <span>Vrij: <b>{count(free)}</b></span>
      <span>Totaal: <b>{count(capacity.total)}</b></span>
    </div>
    {occupancyWarnings ? <CapacityStatusLabel capacity={capacity} /> :
      capacity.total === 0 && <span className="capacity-circle-note">Geen capaciteit</span>}
    {capacity.used > capacity.total && <Failure message="De API meldt meer bezetting dan berekende capaciteit." />}
  </div>;
}
