import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { BuildingLocationsPage, BuildingsPage, ProgressPage, SettingsButton, SettingsDialog, SettingsGroup, VehiclesSection, vehicleStatusLabel, vehicleStatusNames, VehicleUsagePage } from "./DashboardPages";
import { accountUsername, dashboardSessionStatus, defaultOverviewStatistics, parseOverviewStatistics, parseVehicleBuildingSelection, parseVehicleStatusSelection, read, savePageSettings,
  type OverviewStatisticKey, type VehicleBuildingSelection, type VehicleStatusSelection } from "./page-data";
import { schoolingRecords } from "./schoolings";
import { defaultRefreshMinutes, parseRefreshMinutes, refreshCountdown, refreshDue } from "./refresh-interval";
import { AccountPage, AlliancePage, BuildingDetailsPage, CreditsPage, DesktopIssuesOverview, SchoolingsPage, SuggestionsPage } from "./AccountPages";
import { AllianceEventsPage, AllianceMissionsPage, AwardsPage, EventsPage, InformationPage, MissionsPage, PlannedMissionsPage, POIPage } from "./InformationPages";
import { infoblocksAllowed, isInfoblockPage } from "./infoblocks";
import { RawResponsesPage } from "./RawResponsesPage";
import { ErrorReportPanel } from "./ErrorReportPanel";
import { EquipmentsPage } from "./EquipmentsPage";
import { FavoriteButton, favoriteKey, useFavorites, type Favorite } from "./favorites";
import { capacityOverview, parseBuildings, parseEquipments, parseVehicleUsage } from "./dashboard-model";
import { clearReportIssues, recordAppIssue } from "./error-report";
import { navigationGroups, navigationPages, pageAllowed, pageLabel, type PageKey } from "./navigation";
import {
  dashboardResources,
  type AppInfo,
  type DashboardData,
  type DashboardResourceKey,
  type UpdateStatus,
} from "../../shared/contracts";

declare const __PROJECT_STATS__: { files: number; lines: number };

function recordsFrom(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    const nestedArray = Object.values(data).find(Array.isArray);
    if (nestedArray) return nestedArray;
  }
  return data === null || data === undefined ? [] : [data];
}

export function RefreshCountdown({ lastUpdated, minutes }: { lastUpdated: Date; minutes: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [lastUpdated, minutes]);
  const countdown = refreshCountdown(lastUpdated.getTime(), now, minutes);
  return <span className="refresh-countdown" title={`Vernieuwen over ${countdown}`}>
    <span className="countdown-label">Vernieuwen over </span>{countdown}
  </span>;
}

type OverviewStatisticCard = {
  key: OverviewStatisticKey; label: string; value: string | number; hint: string; page: PageKey; onClick?: () => void;
};

export function OverviewSummary({ data, username, lastUpdated, loading, autoRefresh, refreshMinutes, onNavigate, onRefresh, onSelectVehicleStatus }: {
  data: DashboardData; username: string | null; lastUpdated: Date | null; loading: boolean;
  autoRefresh: boolean; refreshMinutes: number; onNavigate: (page: PageKey) => void; onRefresh: () => void;
  onSelectVehicleStatus: (status: number | null) => void;
}) {
  const [selectedStatistics, setSelectedStatistics] = useState<OverviewStatisticKey[]>([...defaultOverviewStatistics]);
  const [settingsError, setSettingsError] = useState("");
  const [settingsReady, setSettingsReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("mks-overview-statistics");
      if (saved !== null) setSelectedStatistics(parseOverviewStatistics(saved));
      else {
        const legacy = localStorage.getItem("mks-overview-hidden-statistics");
        if (legacy !== null) {
          const hidden = parseOverviewStatistics(legacy);
          setSelectedStatistics(defaultOverviewStatistics.filter((key) => !hidden.includes(key)));
        }
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "De overzichtsinstellingen konden niet worden gelezen.";
      recordAppIssue("Overzichtsinstellingen", message);
      setSettingsError(message);
    }
    setSettingsReady(true);
  }, []);
  function changeStatistics(selection: OverviewStatisticKey[]): void {
    try {
      localStorage.setItem("mks-overview-statistics", JSON.stringify(selection));
      setSelectedStatistics(selection);
      setSettingsError("");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "De overzichtsinstellingen konden niet worden opgeslagen.";
      recordAppIssue("Overzichtsinstellingen", message);
      setSettingsError(message);
    }
  }
  const balances = read(data.credits, (value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("De accountgegevens hebben een ongeldig formaat.");
    }
    function amount(input: unknown): string {
      if (input === undefined || input === null) return "Niet beschikbaar";
      const number = typeof input === "number" ? input :
        typeof input === "string" && /^-?\d+(?:\.\d+)?$/.test(input.trim()) ? Number(input) : NaN;
      if (!Number.isFinite(number)) throw new Error("Het accountsaldo heeft een ongeldig formaat.");
      return number.toLocaleString("nl-NL", { maximumFractionDigits: 2 });
    }
    const account = value as Record<string, unknown>;
    return {
      credits: amount(account.credits_user_current ?? account.credits),
      coins: amount(account.coins_user_current ?? account.coins),
    };
  });
  const equipment = selectedStatistics.includes("equipments") ? read(data.equipments, parseEquipments) : null;
  const schoolings = selectedStatistics.includes("schoolings") ? read(data.schoolings, (value) =>
    schoolingRecords(value).filter((schooling) => {
      if (typeof schooling.running !== "boolean") throw new Error("Een opleiding heeft geen geldige gestartstatus.");
      return schooling.running;
    }).length) : null;
  const capacity = selectedStatistics.some((key) => ["beds", "cells", "freeClassrooms", "usedClassrooms"].includes(key)) ?
    read(data.buildings, (value) => {
      const available = {
        beds: { free: 0, total: 0, used: 0, overflow: false },
        cells: { free: 0, total: 0, used: 0, overflow: false },
        classrooms: { free: 0, total: 0, used: 0, overflow: false },
      };
      for (const building of parseBuildings(value)) {
        const overview = capacityOverview([building]);
        const capacities = { ...overview, classrooms: overview.schools.reduce((sum, school) =>
          ({ total: sum.total + school.total, used: sum.used + school.used }), { total: 0, used: 0 }) };
        for (const kind of ["beds", "cells", "classrooms"] as const) {
          available[kind].free += Math.max(0, capacities[kind].total - capacities[kind].used);
          available[kind].total += capacities[kind].total;
          available[kind].used += capacities[kind].used;
          available[kind].overflow ||= capacities[kind].used > capacities[kind].total;
        }
      }
      return available;
    }) : null;
  const vehicles = read(data.vehicles, parseVehicleUsage);
  const selectedStatusKeys = selectedStatistics.filter((key) => key.startsWith("vehicleStatus:"));
  const statusCounts = new Map<number | null, number>();
  if (vehicles.ok) {
    for (const vehicle of vehicles.value) statusCounts.set(vehicle.status, (statusCounts.get(vehicle.status) ?? 0) + 1);
  }
  const statuses = [...new Set([
    ...Object.keys(vehicleStatusNames).map(Number), null,
    ...statusCounts.keys(),
    ...selectedStatusKeys.map((key) => key === "vehicleStatus:unknown" ? null : Number(key.slice("vehicleStatus:".length))),
  ])].sort((a, b) => a === null ? 1 : b === null ? -1 : a - b);
  const statisticErrors = [
    equipment && !equipment.ok ? `Equipment: ${equipment.error}` : "",
    schoolings && !schoolings.ok ? `Lopende opleidingen: ${schoolings.error}` : "",
    capacity && !capacity.ok ? `Capaciteit: ${capacity.error}` : "",
    selectedStatusKeys.length && !vehicles.ok ? `Voertuigstatussen: ${vehicles.error}` : "",
  ].filter(Boolean).join(" ");
  useEffect(() => {
    if (statisticErrors) recordAppIssue("Overzichtsstatistieken", statisticErrors);
  }, [statisticErrors]);
  const cards: OverviewStatisticCard[] = [
    { key: "vehicles", label: "Voertuigen", value: resourceCount(data, "vehicles"), hint: "klaar voor jouw inzetten", page: "vehicles" },
    { key: "buildings", label: "Gebouwen", value: resourceCount(data, "buildings"), hint: "jouw netwerk van locaties", page: "buildings" },
    { key: "credits", label: "Credits", value: balances.ok ? balances.value.credits : "Niet beschikbaar", hint: "beschikbaar saldo", page: "credits" },
    { key: "coins", label: "Coins", value: balances.ok ? balances.value.coins : "Niet beschikbaar", hint: "beschikbaar saldo", page: "credits" },
    { key: "equipments", label: "Equipment", value: equipment?.ok ? equipment.value.length.toLocaleString("nl-NL") : "Niet beschikbaar",
      hint: "items in bezit", page: "equipments" },
    { key: "beds", label: "Vrije ziekenhuisbedden", value: capacity?.ok ? capacity.value.beds.free.toLocaleString("nl-NL") : "Niet beschikbaar",
      hint: capacity?.ok ? `van ${capacity.value.beds.total.toLocaleString("nl-NL")} bij eigen ziekenhuizen${capacity.value.beds.overflow ? " - bezetting boven capaciteit" : ""}` :
        "bij eigen ziekenhuizen", page: "hospitals" },
    { key: "cells", label: "Vrije cellen", value: capacity?.ok ? capacity.value.cells.free.toLocaleString("nl-NL") : "Niet beschikbaar",
      hint: capacity?.ok ? `van ${capacity.value.cells.total.toLocaleString("nl-NL")} bij eigen cellen${capacity.value.cells.overflow ? " - bezetting boven capaciteit" : ""}` :
        "bij eigen cellen", page: "cells" },
    { key: "schoolings", label: "Lopende opleidingen", value: schoolings?.ok ? schoolings.value.toLocaleString("nl-NL") : "Niet beschikbaar",
      hint: "gestarte eigen opleidingen", page: "schoolings" },
    { key: "freeClassrooms", label: "Vrije klaslokalen", value: capacity?.ok ? capacity.value.classrooms.free.toLocaleString("nl-NL") : "Niet beschikbaar",
      hint: capacity?.ok ? `van ${capacity.value.classrooms.total.toLocaleString("nl-NL")} bij eigen scholen${capacity.value.classrooms.overflow ? " - bezetting boven capaciteit" : ""}` :
        "bij eigen scholen", page: "progressdata" },
    { key: "usedClassrooms", label: "Bezette klaslokalen", value: capacity?.ok ? capacity.value.classrooms.used.toLocaleString("nl-NL") : "Niet beschikbaar",
      hint: capacity?.ok ? `van ${capacity.value.classrooms.total.toLocaleString("nl-NL")} bij eigen scholen${capacity.value.classrooms.overflow ? " - bezetting boven capaciteit" : ""}` :
        "bij eigen scholen", page: "progressdata" },
  ];
  const statusCards = statuses.map<OverviewStatisticCard>((status) => ({
    key: `vehicleStatus:${status ?? "unknown"}`, label: `Voertuigen: ${vehicleStatusLabel(status)}`,
    value: vehicles.ok ? (statusCounts.get(status) ?? 0).toLocaleString("nl-NL") : "Niet beschikbaar",
    hint: status === null ? "zonder zichtbare status" : `zichtbare status ${status}`,
    page: "vehicles", onClick: () => onSelectVehicleStatus(status),
  }));
  const defaultOrder = [...cards, ...statusCards].filter((card) => selectedStatistics.includes(card.key));
  const visibleCards = [...defaultOrder].sort((a, b) => selectedStatistics.indexOf(a.key) - selectedStatistics.indexOf(b.key));
  const customizedOrder = visibleCards.some((card, index) => card.key !== defaultOrder[index].key);
  const selectedCardCount = cards.filter((card) => selectedStatistics.includes(card.key)).length;
  const customized = selectedCardCount !== defaultOverviewStatistics.length ||
    defaultOverviewStatistics.some((key) => !selectedStatistics.includes(key));
  function statisticOptions(options: OverviewStatisticCard[]) {
    return <div className="vehicle-filter-options">
      {options.map((card) => <label className="progress-setting" key={card.key}><span>{card.label}</span>
        <input type="checkbox" className="settings-toggle" checked={selectedStatistics.includes(card.key)}
          disabled={!settingsReady} onChange={(event) => changeStatistics(event.target.checked
            ? [...selectedStatistics, card.key] : selectedStatistics.filter((key) => key !== card.key))} /></label>)}
    </div>;
  }
  function moveStatistic(key: OverviewStatisticKey, destination: number, control: HTMLButtonElement): void {
    const updated = selectedStatistics.filter((item) => item !== key);
    updated.splice(destination, 0, key);
    changeStatistics(updated);
    queueMicrotask(() => control.focus());
  }
  return (
    <div className="overview-summary">
      <section className="overview-welcome" aria-labelledby="overview-welcome-title">
        <div>
          <span className="eyebrow">JOUW MELDKAMER IN BEELD</span>
          <h2 id="overview-welcome-title">{username ? `Welkom terug, ${username}` : "Welkom terug"}</h2>
          <p>Je voertuigen, locaties en team. Alles op één plek.</p>
        </div>
        <div className="overview-welcome-actions">
          <SettingsButton label="Instellingen voor overzicht" activeCount={Number(customized) + Number(selectedStatusKeys.length > 0) + Number(customizedOrder)}
            onClick={() => setSettingsOpen(true)} />
          <button className="button button-primary" disabled={loading} onClick={onRefresh}>
            {loading ? "Gegevens ophalen..." : "Gegevens vernieuwen"}
          </button>
        </div>
      </section>
      <SettingsDialog title="Instellingen overzicht" titleId="overview-settings-title" open={settingsOpen}
        onClose={() => setSettingsOpen(false)} onReset={settingsReady ? () => changeStatistics([...defaultOverviewStatistics]) : undefined}>
        <p>Kies welke statistiekkaarten op de startpagina zichtbaar zijn. Wijzigingen worden direct toegepast en bewaard.</p>
        {settingsError && <div className="notice notice-error" role="alert">{settingsError}</div>}
        {statisticErrors && <div className="notice notice-error" role="alert">{statisticErrors}</div>}
        <SettingsGroup label="Statistieken" description={`${selectedCardCount} van ${cards.length} geselecteerd`}
          active={customized} onReset={settingsReady ? () => changeStatistics([...selectedStatistics, ...cards.filter((card) => !selectedStatistics.includes(card.key)).map((card) => card.key)]) : undefined}
          onClear={settingsReady ? () => changeStatistics(selectedStatusKeys) : undefined}>
          {statisticOptions(cards)}
        </SettingsGroup>
        <SettingsGroup label="Voertuigen per status" description={`${selectedStatusKeys.length} van ${statusCards.length} geselecteerd`}
          active={selectedStatusKeys.length > 0}
          onReset={settingsReady ? () => changeStatistics([...selectedStatistics, ...statusCards.filter((card) => !selectedStatistics.includes(card.key)).map((card) => card.key)]) : undefined}
          onClear={settingsReady ? () => changeStatistics(selectedStatistics.filter((key) => !key.startsWith("vehicleStatus:"))) : undefined}>
          {statisticOptions(statusCards)}
        </SettingsGroup>
        <SettingsGroup label="Volgorde" description={`${visibleCards.length} geselecteerde kaarten`} active={customizedOrder}>
          <p className="setting-description">Verplaats kaarten omhoog of omlaag. Nieuw ingeschakelde kaarten worden achteraan toegevoegd.</p>
          {visibleCards.length === 0 ? <p>Selecteer eerst statistiekkaarten om de volgorde aan te passen.</p> :
            <ol className="vehicle-filter-options overview-stat-order" aria-label="Volgorde van statistieken">
              {visibleCards.map((card, index) => <li key={card.key}>
                <span>{index + 1}. {card.label}</span>
                <div className="overview-stat-order-controls">
                  <button type="button" className="button button-secondary" aria-label={`${card.label} omhoog verplaatsen`}
                    aria-disabled={index === 0 || !settingsReady}
                    onClick={(event) => { if (index > 0 && settingsReady) moveStatistic(card.key, index - 1, event.currentTarget); }}>Omhoog</button>
                  <button type="button" className="button button-secondary" aria-label={`${card.label} omlaag verplaatsen`}
                    aria-disabled={index === visibleCards.length - 1 || !settingsReady}
                    onClick={(event) => { if (index < visibleCards.length - 1 && settingsReady) moveStatistic(card.key, index + 1, event.currentTarget); }}>Omlaag</button>
                </div>
              </li>)}
            </ol>}
          <div className="vehicle-filter-actions">
            <button type="button" className="button button-secondary" disabled={!settingsReady}
              onClick={() => changeStatistics(defaultOrder.map((card) => card.key))}>Standaardvolgorde</button>
          </div>
        </SettingsGroup>
      </SettingsDialog>
      <div className="overview-refresh" role="status">
        <span>{loading ? "Je gegevens worden vernieuwd..." : lastUpdated
          ? `Laatst opgehaald: ${lastUpdated.toLocaleString("nl-NL", { dateStyle: "short", timeStyle: "short" })}`
          : "Nog geen gegevens opgehaald"}</span>
        <span>{autoRefresh ? `Automatisch vernieuwen: elke ${refreshMinutes} ${refreshMinutes === 1 ? "minuut" : "minuten"}` : "Automatisch vernieuwen staat uit"}</span>
      </div>
      {!balances.ok && <div className="notice notice-error" role="alert">{balances.error}</div>}
      {statisticErrors && <div className="notice notice-error" role="alert">{statisticErrors}</div>}
      {settingsError && <div className="notice notice-error" role="alert">{settingsError}</div>}
      {visibleCards.length === 0 ? <div className="empty-state">Geen statistiekkaarten geselecteerd. Pas de overzichtsinstellingen aan om kaarten te tonen.</div> :
      <section className="summary-row" aria-label="Jouw statistieken">
        {visibleCards.map((card) => (
          <button className="summary-card overview-stat" key={card.label} onClick={card.onClick ?? (() => onNavigate(card.page))}>
            <span className="overview-stat-heading">
              <span className="summary-label">{card.label}</span>
              <span className="overview-stat-icon" aria-hidden="true">{card.label.slice(0, 1)}</span>
            </span>
            <strong>{card.value}</strong>
            <span className="summary-hint">{card.hint}</span>
          </button>
        ))}
      </section>}
      <nav className="overview-shortcuts" aria-label="Snelle acties">
        <span>Direct naar</span>
        <button className="button button-secondary" onClick={() => onNavigate("allianceInfo")}>Mijn team</button>
        <button className="button button-secondary" onClick={() => onNavigate("progressdata")}>Capaciteit</button>
        <button className="button button-secondary" onClick={() => onNavigate("schoolings")}>Opleidingen</button>
        <button className="button button-secondary" onClick={() => onNavigate("settings")}>Instellingen</button>
      </nav>
    </div>
  );
}

export function UsageRegistrationNotice() {
  return (
    <div className="session-help">
      <p>De app verzamelt gebruiksgegevens.</p>
      <details>
        <summary>Meer details</summary>
        <p>
          Bij aanmelden sturen we je speler-ID, spelersnaam, appversie en of je Beta gebruikt naar de
          developer om eerste en laatste gebruik bij te houden.
          Maximaal eenmaal succesvol per kalenderdag (Nederlandse tijd) per account op deze installatie.
          Je SessionID en overige spelgegevens worden niet meegestuurd.
          Bij een fout kan de app het bij een volgende gegevensverversing opnieuw proberen.
        </p>
      </details>
    </div>
  );
}

export function AboutPage({ appInfo }: { appInfo: AppInfo | null }) {
  const [linkError, setLinkError] = useState("");
  const links = [
    ["Project op GitHub", "https://github.com/MKS-Dashboard/mks-dashboard-v2"],
    ["Releaseopmerkingen", "https://github.com/MKS-Dashboard/mks-dashboard-v2/releases"],
    ["Probleem melden of suggestie doen", "https://github.com/MKS-Dashboard/mks-dashboard-v2/issues/new/choose"],
    ["Bijdragers", "https://github.com/MKS-Dashboard/mks-dashboard-v2/graphs/contributors"],
    ["Oorspronkelijke webapp", "https://github.com/MKS-Dashboard/mks-dashboard.github.io"],
    ["Meldkamerspel", "https://meldkamerspel.com"],
    ["Openbare missiegegevens", "https://github.com/Piet2001/Missionfiles-All-Versions"],
  ] as const;
  async function openLink(url: string): Promise<void> {
    setLinkError("");
    try {
      await window.mksDashboard.openExternal(url);
    } catch (cause) {
      setLinkError(cause instanceof Error ? cause.message : "De link kon niet worden geopend.");
    }
  }
  return (
    <section className="settings-panel" aria-labelledby="about-title">
      <div className="settings-heading">
        <h2 id="about-title">Over de app</h2>
        <p>{appInfo ? `Versie ${appInfo.version} — ${appInfo.channel === "test" ? "TST" : appInfo.channel === "dev" ? "Beta" : "Stable"}` : "Versie laden..."}</p>
      </div>
      <div className="settings-option">
        <div className="settings-option-copy">
          <h3>Over MKS Dashboard</h3>
          <p>Een Windows-app met overzicht over je Meldkamerspel-account, voertuigen, gebouwen en team.</p>
          <p>Een project van MKS Dashboard, gebaseerd op de oorspronkelijke webapp en onderhouden met hulp van bijdragers.</p>
          <p>Dit is een onafhankelijk project, geen officiële app van Meldkamerspel.</p>
          <h4>Het project in cijfers</h4>
          <p>{__PROJECT_STATS__.files.toLocaleString("nl-NL")} broncodebestanden en
            {" "}{__PROJECT_STATS__.lines.toLocaleString("nl-NL")} niet-lege regels broncode.</p>
          <p>Inclusief tests en buildscripts; exclusief databestanden, documentatie, dependencies en
            gegenereerde bestanden. Commentaarregels tellen mee. Gemeten bij het starten of bouwen van deze versie.</p>
        </div>
      </div>
      <div className="settings-option">
        <div className="settings-option-copy">
          <h3>Privacy</h3>
          <p>De app leest je spelgegevens rechtstreeks bij Meldkamerspel en wijzigt niets in je spelaccount.</p>
          <p>Je SessionID wordt alleen naar Meldkamerspel gestuurd. Je kunt deze versleuteld op je pc bewaren.
            Behandel je SessionID als een wachtwoord en deel deze nooit.</p>
          <h4>Gebruiksregistratie</h4>
          <UsageRegistrationNotice />
        </div>
      </div>
      <div className="settings-option">
        <div className="settings-option-copy">
          <h3>Links &amp; credits</h3>
          <p>Spelgegevens komen van Meldkamerspel. De vaste spelcatalogi zijn gebaseerd op de oorspronkelijke
            webapp; aanvullende openbare missiegegevens komen uit Missionfiles-All-Versions.</p>
          <p>Gebouwd met Electron, React en TypeScript. Met dank aan de makers van de gebruikte software,
            gegevensbronnen en alle projectbijdragers.</p>
          {linkError && <div className="notice notice-error" role="alert">{linkError}</div>}
          <ul>
            {links.map(([label, url]) => (
              <li key={url}>
                <a href={url} onClick={(event) => {
                  event.preventDefault();
                  void openLink(url);
                }}>{label}</a>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <DesktopIssuesOverview />
    </section>
  );
}

export function SessionIdInstructions() {
  return (
    <details className="session-help">
      <summary>Hoe vind ik mijn SessionID?</summary>
      <ol>
        <li>Open <code>https://meldkamerspel.com</code> in je browser en log in op je spelaccount.</li>
        <li>Druk op <kbd>F12</kbd> om de ontwikkelaarstools van die browser te openen, niet die van de dashboardapp.</li>
        <li>
          <strong>Chrome / Edge:</strong> kies <strong>Application (Applicatie)</strong>, open
          {" "}<strong>Cookies</strong> onder <strong>Storage (Opslag)</strong> en selecteer de Meldkamerspel-website.
          <br />
          <strong>Firefox:</strong> kies <strong>Storage (Opslag)</strong>, open <strong>Cookies</strong> en
          selecteer de Meldkamerspel-website.
        </li>
        <li>Zoek de cookie <code>_session_id</code> en kopieer alleen de <strong>Value (Waarde)</strong>, niet de cookienaam.</li>
        <li>Plak deze waarde in het SessionID-veld hierboven en klik op <strong>SessionID opslaan en ophalen</strong>.</li>
      </ol>
      <p>Behandel je SessionID als een wachtwoord: deel deze nooit, ook niet in screenshots of foutrapporten.</p>
    </details>
  );
}

export function SavedSessionNotice({ status }: { status: "valid" | "invalid" | "unverified" }) {
  if (status === "invalid") {
    return <p id="session-status" className="notice notice-error" role="alert">
      Je SessionID is verlopen of ongeldig. Log opnieuw in bij Meldkamerspel en plak je nieuwe SessionID hieronder.
    </p>;
  }
  return <p id="session-status" className="saved-session-note" role="status">
    {status === "valid"
      ? "Er staat al een SessionID ingesteld. Vul alleen iets in als je deze wilt vervangen."
      : "Er staat een SessionID ingesteld, maar deze kon niet worden gecontroleerd. Controleer je internetverbinding en probeer opnieuw."}
  </p>;
}

function App() {
  const userMenu = useRef<HTMLDetailsElement>(null);
  const refreshInFlight = useRef(false);
  const [page, setPage] = useState<PageKey>("overview");
  const [menuExpanded, setMenuExpanded] = useState(true);
  const [data, setData] = useState<DashboardData | null>(null);
  const [hasSessionId, setHasSessionId] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [sessionDraft, setSessionDraft] = useState("");
  const [rememberSession, setRememberSession] = useState(true);
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");
  const [usageError, setUsageError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: "idle" });
  const [infoblocks, setInfoblocks] = useState(false);
  const [devMode, setDevMode] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [refreshMinutes, setRefreshMinutes] = useState(defaultRefreshMinutes);
  const [refreshDraft, setRefreshDraft] = useState(String(defaultRefreshMinutes));
  const [refreshSettingError, setRefreshSettingError] = useState("");
  const [refreshSettingsLoaded, setRefreshSettingsLoaded] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [selectedVehicleTypeId, setSelectedVehicleTypeId] = useState<number | null>(null);
  const [vehicleStatusSelection, setVehicleStatusSelection] = useState<VehicleStatusSelection>({ mode: "exclude", statuses: [] });
  const [vehicleStatusError, setVehicleStatusError] = useState("");
  const [vehicleBuildingSelection, setVehicleBuildingSelection] = useState<VehicleBuildingSelection>(null);
  const [vehicleBuildingError, setVehicleBuildingError] = useState("");
  const [selectedEquipmentType, setSelectedEquipmentType] = useState<string | null>(null);
  const [gameVersion, setGameVersion] = useState<"brandweer" | "politie">("brandweer");
  const gameVersionRef = useRef(gameVersion);
  const [dataGameVersion, setDataGameVersion] = useState<"brandweer" | "politie" | null>(null);
  const [selectedBuildingId, setSelectedBuildingId] = useState<number | null>(null);
  const { favorites, error: favoritesError, ready: favoritesReady, toggle: toggleFavorite,
    enabled: favoritesEnabled, changeEnabled: changeFavoritesEnabled,
    settingError: favoritesSettingError, settingsReady: favoritesSettingsReady } = useFavorites();
  const sessionStatus = data ? dashboardSessionStatus(data) : "unverified";
  const sessionInvalid = sessionStatus === "invalid";

  useEffect(() => {
    if (error) recordAppIssue("App", error);
    if (usageError) recordAppIssue("Gebruiksregistratie", usageError);
    if (refreshSettingError) recordAppIssue("Instellingen", refreshSettingError);
    if (vehicleStatusError) recordAppIssue("Voertuigstatusfilter", vehicleStatusError);
    if (vehicleBuildingError) recordAppIssue("Standplaatsfilter", vehicleBuildingError);
  }, [error, usageError, refreshSettingError, vehicleStatusError, vehicleBuildingError]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("mks-vehicle-status-filter");
      if (saved !== null) setVehicleStatusSelection(parseVehicleStatusSelection(saved));
    } catch (cause) {
      setVehicleStatusError(cause instanceof Error ? cause.message : "De voertuigstatusfilter kon niet worden geladen.");
    }
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("mks-vehicle-building-filter");
      if (saved !== null) setVehicleBuildingSelection(parseVehicleBuildingSelection(saved));
    } catch (cause) {
      setVehicleBuildingError(cause instanceof Error ? cause.message : "Het standplaatsfilter kon niet worden geladen.");
    }
  }, []);

  function changeVehicleBuildingSelection(selection: VehicleBuildingSelection): boolean {
    try {
      localStorage.setItem("mks-vehicle-building-filter", JSON.stringify(selection));
      setVehicleBuildingSelection(selection);
      setVehicleBuildingError("");
      return true;
    } catch (cause) {
      setVehicleBuildingError(cause instanceof Error ? cause.message : "Het standplaatsfilter kon niet worden opgeslagen.");
      return false;
    }
  }

  function changeVehicleStatusSelection(selection: VehicleStatusSelection): boolean {
    try {
      localStorage.setItem("mks-vehicle-status-filter", JSON.stringify(selection));
      setVehicleStatusSelection(selection);
      setVehicleStatusError("");
      return true;
    } catch (cause) {
      setVehicleStatusError(cause instanceof Error ? cause.message : "De voertuigstatusfilter kon niet worden opgeslagen.");
      return false;
    }
  }

  function showVehiclesForStatus(type: number | null, status: number | null): void {
    if (!changeVehicleBuildingSelection(null)) return;
    if (!changeVehicleStatusSelection({ mode: "include", statuses: [status] })) return;
    setSelectedVehicleTypeId(type);
    setPage("vehicles");
  }

  function resetVehicleFilters(): void {
    const selection: VehicleStatusSelection = { mode: "exclude", statuses: [] };
    try {
      savePageSettings({
        "mks-vehicle-status-filter": JSON.stringify(selection),
        "mks-vehicle-building-filter": "null",
      });
      setVehicleStatusSelection(selection);
      setVehicleBuildingSelection(null);
      setVehicleStatusError("");
      setVehicleBuildingError("");
    } catch (cause) {
      setVehicleStatusError(cause instanceof Error ? cause.message : "De standaardfilters konden niet worden opgeslagen.");
    }
  }

  useEffect(() => {
    const onError = (event: ErrorEvent) => recordAppIssue("Runtime", event.message);
    const onRejection = (event: PromiseRejectionEvent) => recordAppIssue("Onverwerkte promise", event.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("mks-refresh-minutes");
      const enabled = localStorage.getItem("mks-auto-refresh");
      const version = localStorage.getItem("mks-game-version");
      if (enabled !== null && enabled !== "true" && enabled !== "false") {
        throw new Error("De opgeslagen instelling voor automatisch vernieuwen is ongeldig.");
      }
      const minutes = saved === null ? defaultRefreshMinutes : parseRefreshMinutes(saved);
      setRefreshMinutes(minutes);
      setRefreshDraft(String(minutes));
      setAutoRefresh(enabled !== "false");
      if (version === "politie" || version === "brandweer") {
        gameVersionRef.current = version;
        setGameVersion(version);
      }
      setRefreshSettingsLoaded(true);
    } catch (cause) {
      setRefreshSettingError(cause instanceof Error ? cause.message : "Het vernieuwingsinterval kon niet worden geladen.");
    }
  }, []);

  function changeAutoRefresh(enabled: boolean): void {
    try {
      localStorage.setItem("mks-auto-refresh", String(enabled));
      setAutoRefresh(enabled);
    } catch (cause) {
      setRefreshSettingError(cause instanceof Error ? cause.message : "Automatisch vernieuwen kon niet worden opgeslagen.");
    }
  }

  function saveRefreshInterval(): void {
    try {
      const minutes = parseRefreshMinutes(refreshDraft);
      localStorage.setItem("mks-refresh-minutes", String(minutes));
      setRefreshMinutes(minutes);
      setRefreshDraft(String(minutes));
      setRefreshSettingsLoaded(true);
      setRefreshSettingError("");
    } catch (cause) {
      setRefreshSettingError(cause instanceof Error ? cause.message : "Het vernieuwingsinterval kon niet worden opgeslagen.");
    }
  }

  function changeGameVersion(version: "brandweer" | "politie"): void {
    try {
      localStorage.setItem("mks-game-version", version);
      gameVersionRef.current = version;
      setGameVersion(version);
      setSelectedBuildingId(null);
    } catch (cause) {
      setRefreshSettingError(cause instanceof Error ? cause.message : "De spelversie kon niet worden opgeslagen.");
    }
  }

  useEffect(() => {
    if (updateStatus.state === "error" && updating) {
      setUpdating(false);
      setError(updateStatus.message ?? "Update uitvoeren is mislukt.");
    }
  }, [updateStatus, updating]);

  useEffect(() => {
    function closeUserMenu(event: PointerEvent) {
      if (event.target instanceof Node && !userMenu.current?.contains(event.target)) {
        if (userMenu.current) userMenu.current.open = false;
      }
    }
    document.addEventListener("pointerdown", closeUserMenu);
    return () => document.removeEventListener("pointerdown", closeUserMenu);
  }, []);

  useEffect(() => {
    try {
      for (const [key, label, setter] of [
        ["mks-infoblocks", "Infoblocks", setInfoblocks],
        ["mks-dev-mode", "Dev mode", setDevMode],
      ] as const) {
        const saved = localStorage.getItem(key);
        if (saved !== null && saved !== "true" && saved !== "false") {
          throw new Error(`De opgeslagen instelling voor ${label} is ongeldig.`);
        }
        setter(saved === "true");
      }
      setSettingsLoaded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Instellingen konden niet worden geladen.");
    }
  }, []);

  const showInfoblocks = infoblocksAllowed(appInfo?.channel, infoblocks);
  const showDevMode = (appInfo?.channel === "dev" || appInfo?.channel === "test") && devMode;
  const allowed = (key: PageKey) => pageAllowed(key, signedIn, appInfo?.channel, infoblocks, devMode);
  const visibleResources = dashboardResources.filter((item) => item.key !== "credits" && allowed(item.key));
  const visiblePages = navigationPages.filter((item) => item.key !== "credits" && allowed(item.key));
  const currentPageAllowed = allowed(page);

  useEffect(() => {
    if (!currentPageAllowed) setPage("overview");
  }, [currentPageAllowed]);

  function changeSetting(setting: "infoblocks" | "dev-mode", enabled: boolean): void {
    try {
      localStorage.setItem(`mks-${setting}`, String(enabled));
      if (setting === "infoblocks") setInfoblocks(enabled);
      else setDevMode(enabled);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "De instelling kon niet worden opgeslagen.");
    }
  }

  useEffect(() => {
    let active = true;
    const unsubscribe = window.mksDashboard.onUpdateStatus(setUpdateStatus);

    void Promise.all([
      window.mksDashboard.getAppInfo(),
      window.mksDashboard.getUpdateStatus(),
    ]).then(([info, status]) => {
      if (!active) return;
      setAppInfo(info);
      setUpdateStatus(status);
    }).catch((cause: unknown) => {
      if (!active) return;
      setUpdateStatus({
        state: "error",
        message: cause instanceof Error ? cause.message : "Controleren op updates is mislukt.",
      });
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const refresh = useCallback(async () => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    setLoading(true);
    setError("");
    try {
      const sourceVersion = gameVersionRef.current;
      const result = await window.mksDashboard.loadDashboard();
      setData(result);
      setDataGameVersion(sourceVersion);
      setLastUpdated(new Date());
      const status = dashboardSessionStatus(result);
      const sessionAccepted = status === "valid";
      setSignedIn(sessionAccepted);
      setShowSessionForm(!sessionAccepted);
      if (result.credits.ok) {
        try {
          await window.mksDashboard.logUserUsage();
          setUsageError("");
        } catch (cause) {
          setUsageError(cause instanceof Error
            ? `Gebruiksregistratie: ${cause.message}` : "Gebruiksregistratie is mislukt. Je kunt het dashboard blijven gebruiken.");
        }
      }
      if (!sessionAccepted) {
        const auth = await window.mksDashboard.getAuthStatus();
        if (auth.hasSessionId && status !== "invalid") setError("De gamegegevens zijn niet opgehaald. Controleer je SessionID en internetverbinding.");
      }
    } catch (cause) {
      setSignedIn(false);
      setError(cause instanceof Error ? cause.message : "De gegevens konden niet worden opgehaald.");
      setShowSessionForm(true);
    } finally {
      refreshInFlight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!autoRefresh || !signedIn || !refreshSettingsLoaded || !lastUpdated || checkingSession || loading || loggingOut || updating) return;
    const timer = setInterval(() => {
      if (refreshDue(lastUpdated.getTime(), Date.now(), refreshMinutes)) void refresh();
    }, 1000);
    return () => clearInterval(timer);
  }, [autoRefresh, signedIn, refreshSettingsLoaded, lastUpdated, checkingSession, loading, loggingOut, updating, refreshMinutes, refresh]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const status = await window.mksDashboard.getAuthStatus();
        if (!active) return;
        setHasSessionId(status.hasSessionId);
        if (status.hasSessionId) {
          await refresh();
        } else {
          setShowSessionForm(true);
        }
      } catch (cause) {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : "De opgeslagen SessionID kon niet worden geladen.");
        setShowSessionForm(true);
      } finally {
        if (active) setCheckingSession(false);
      }
    })();
    return () => { active = false; };
  }, [refresh]);

  const saveAndRefresh = useCallback(async () => {
    setError("");
    setUsageError("");
    try {
      if (sessionDraft.trim()) {
        await window.mksDashboard.setSessionId(sessionDraft, rememberSession);
        setSessionDraft("");
        setHasSessionId(true);
      } else if (!hasSessionId || sessionInvalid) {
        setError(sessionInvalid
          ? "Vul een nieuwe Meldkamerspel-SessionID in. De ingestelde SessionID is verlopen of ongeldig."
          : "Vul je Meldkamerspel-SessionID in voordat je gegevens ophaalt.");
        return;
      }
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "De SessionID kon niet worden ingesteld.");
    }
  }, [hasSessionId, rememberSession, refresh, sessionDraft, sessionInvalid]);

  const deleteSession = useCallback(async () => {
    setLoggingOut(true);
    try {
      await window.mksDashboard.logout();
      setHasSessionId(false);
      setSignedIn(false);
      setSessionDraft("");
      setData(null);
      setSelectedEquipmentType(null);
      setSelectedBuildingId(null);
      clearReportIssues();
      setLastUpdated(null);
      setShowSessionForm(true);
      setPage("overview");
      setError("");
      setUsageError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Uitloggen is mislukt.");
    } finally {
      setLoggingOut(false);
    }
  }, []);

  function runUserAction(action: () => Promise<unknown>): void {
    if (userMenu.current) userMenu.current.open = false;
    void action().catch((cause: unknown) => {
      setError(cause instanceof Error ? cause.message : "De actie kon niet worden uitgevoerd.");
    });
  }

  async function executeUpdate(): Promise<void> {
    setError("");
    setUpdating(true);
    try {
      await window.mksDashboard.installUpdate();
    } catch (cause) {
      setUpdating(false);
      setError(cause instanceof Error ? cause.message : "Update uitvoeren is mislukt.");
    }
  }

  const activeResource = page === "overview"
    ? null
    : dashboardResources.find((resource) => resource.key === page);
  const selectedLabel = pageLabel(page);
  const currentPageFavorite: Favorite = { kind: "page", page };
  const pageIsFavorite = favorites.some((favorite) => favoriteKey(favorite) === favoriteKey(currentPageFavorite));
  const favoriteBuildingIds = favorites.flatMap((favorite) =>
    favorite.kind === "building" && favorite.gameVersion === gameVersion ? [favorite.id] : []);
  const visibleFavorites = favorites.filter((favorite) => favorite.kind === "page" ? allowed(favorite.page)
    : signedIn && favorite.gameVersion === gameVersion);
  const favoriteBuildings = data && dataGameVersion === gameVersion ? read(data.buildings, parseBuildings) : null;
  function openFavorite(favorite: Favorite) {
    if (favorite.kind === "building") {
      if (dataGameVersion !== favorite.gameVersion) {
        setError("Vernieuw eerst de gegevens voor de gekozen spelversie om gebouwfavorieten te openen.");
        return;
      }
      setSelectedBuildingId(favorite.id);
      setPage("buildingLocations");
    } else {
      if (favorite.page === "buildingLocations") setSelectedBuildingId(null);
      if (favorite.page === "vehicles") setSelectedVehicleTypeId(null);
      if (favorite.page === "equipments") setSelectedEquipmentType(null);
      setPage(favorite.page);
    }
  }
  const publicPage = isInfoblockPage(page);
  const username = hasSessionId ? accountUsername(data?.credits) : null;
  const userMenuLabel = username ?? (checkingSession ? "Account laden..." : hasSessionId ? "Naam niet beschikbaar" : "Niet aangemeld");
  const showCountdown = !checkingSession && signedIn && !loading && !loggingOut && autoRefresh && !updating && refreshSettingsLoaded && lastUpdated !== null;
  function navigationButton(item: typeof navigationPages[number]) {
    const resource = dashboardResources.find((entry) => entry.key === item.key);
    return (
      <button className={`nav-item ${page === item.key ? "active" : ""}`} key={item.key}
        title={item.label} onClick={() => {
          if (item.key === "buildingLocations") setSelectedBuildingId(null);
          setPage(item.key);
        }}>
        <span className="nav-icon" aria-hidden="true">{item.label.slice(0, 1)}</span><span className="nav-label">{item.label}</span>
        {resource && data?.[resource.key]?.ok && !["credits", "allianceInfo", "pointsOfInterest"].includes(resource.key) &&
          <span className="nav-count">{resourceCount(data, resource.key)}</span>}
      </button>
    );
  }
  const updateMessage = {
    idle: "",
    checking: "Controleren op updates...",
    available: `Versie ${updateStatus.version ?? ""} is beschikbaar. Klik op Bijwerken om de update uit te voeren.`,
    downloading: `Update downloaden${updateStatus.percent === undefined ? "..." : `: ${updateStatus.percent}%`}`,
    downloaded: `Versie ${updateStatus.version ?? ""} is gedownload en klaar om te installeren.`,
    installing: "De update wordt geinstalleerd. De app opent daarna automatisch.",
    "up-to-date": "Je gebruikt de nieuwste versie van dit kanaal.",
    error: updateStatus.message ? `Updatecontrole mislukt: ${updateStatus.message}` : "Updatecontrole mislukt.",
  }[updateStatus.state];

  return (
    <div className={`app-shell${menuExpanded ? "" : " menu-collapsed"}`}>
      {updating && (
        <div className="update-overlay">
          <section className="update-dialog" role="dialog" aria-modal="true" aria-labelledby="update-title" tabIndex={-1}
            ref={(element) => element?.focus()}>
            <div className="brand-mark">MKS</div>
            <h2 id="update-title">MKS Dashboard bijwerken</h2>
            <p>{updateStatus.state === "installing" || updateStatus.state === "downloaded"
              ? "Download voltooid. De installer neemt het over en opent de app automatisch opnieuw."
              : "De nieuwe versie wordt gedownload. Daarna wordt de app opnieuw gestart en bijgewerkt."}</p>
            <progress max={100} value={updateStatus.percent ?? 0} aria-label="Downloadvoortgang" />
            <div role="status">{updateStatus.state === "installing" || updateStatus.state === "downloaded"
              ? "Installatie voorbereiden..." : `Downloaden: ${updateStatus.percent ?? 0}%`}</div>
            <span>Sluit de app niet af tijdens het bijwerken.</span>
          </section>
        </div>
      )}
      <aside id="sidebar" className="sidebar" inert={updating}>
        <div className="brand">
          <div className="brand-mark">MKS</div>
          <div className="brand-label">
            <strong>{appInfo?.channel === "test" ? "MKS Dashboard TST" : appInfo?.channel === "dev" ? "MKS Dashboard Beta" : "MKS Dashboard"}</strong>
            <span>Desktop</span>
          </div>
        </div>

        {favoritesEnabled && <><div className="nav-heading">FAVORIETEN</div>
        <nav aria-label="Favorieten" className="favorites-nav">
          {visibleFavorites.length === 0 && <p className="favorites-empty">Gebruik de ster om favorieten toe te voegen.</p>}
          {visibleFavorites.map((favorite) => {
            const name = favorite.kind === "page" ? pageLabel(favorite.page) :
              (favoriteBuildings?.ok ? favoriteBuildings.value.find((building) => building.id === favorite.id)?.name : undefined) || favorite.name;
            const active = favorite.kind === "page" ? page === favorite.page :
              page === "buildingLocations" && selectedBuildingId === favorite.id;
            return <div className="favorite-nav-row" key={favoriteKey(favorite)}>
              <button type="button" className={`nav-item ${active ? "active" : ""}`} title={name} onClick={() => openFavorite(favorite)}>
                <span className="nav-icon" aria-hidden="true">{name.slice(0, 1)}</span><span className="nav-label">{name}</span>
              </button>
              <FavoriteButton name={name} selected onClick={() => toggleFavorite(favorite)} />
            </div>;
          })}
        </nav></>}
        <div className="nav-heading">DASHBOARD</div>
        <nav aria-label="Hoofdnavigatie">
          <button className={`nav-item ${page === "overview" ? "active" : ""}`} title="Overzicht" onClick={() => setPage("overview")}>
            <span className="nav-icon" aria-hidden="true">O</span><span className="nav-label">Overzicht</span>
          </button>
          {navigationGroups.map((group) => {
            const items = group.pages.flatMap((key) => visiblePages.filter((item) => item.key === key));
            if (!items.length) return null;
            return (
              <Fragment key={group.label}><details className="nav-group" open>
                <summary className={`nav-item ${group.pages.includes(page) ? "active" : ""}`} title={group.label}>
                  <span className="nav-icon" aria-hidden="true">{group.label.slice(0, 1)}</span><span className="nav-label">{group.label}</span>
                  <span className="nav-group-chevron" aria-hidden="true">▾</span>
                </summary>
                <div className="nav-group-items">{items.map(navigationButton)}</div>
              </details>
              {group.pages.includes("vehicles") && visiblePages.filter((item) => item.key === "equipments").map(navigationButton)}
              </Fragment>
            );
          })}
          {visiblePages.filter((item) => item.key !== "equipments" &&
            !navigationGroups.some((group) => group.pages.includes(item.key))).map(navigationButton)}
          {showDevMode && (
            <button className={`nav-item ${page === "rawResponses" ? "active" : ""}`} title="Raw API-responses" onClick={() => setPage("rawResponses")}>
              <span className="nav-icon" aria-hidden="true">D</span><span className="nav-label">Raw API-responses</span>
            </button>
          )}
        </nav>

        <div className="sidebar-footer">
          <span className={`status-dot ${signedIn ? "connected" : ""}`} />
          <div className={`sidebar-status${showCountdown ? " has-countdown" : ""}`}>{checkingSession ? <span>SessionID controleren</span>
            : signedIn ? loading ? <span>Gegevens ophalen...</span>
              : loggingOut ? <span>Uitloggen...</span>
                : !autoRefresh ? <span>Automatisch vernieuwen uit</span>
                  : updating || !refreshSettingsLoaded || !lastUpdated ? <span>Vernieuwen gepauzeerd</span>
                    : <RefreshCountdown lastUpdated={lastUpdated} minutes={refreshMinutes} />
              : <span>{hasSessionId ? "SessionID ingesteld" : "Geen SessionID ingesteld"}</span>}</div>
        </div>
      </aside>

      <main className="main-area" inert={updating}>
        <header className="topbar">
          <div className="topbar-heading">
            <button type="button" className="button button-secondary menu-toggle" aria-controls="sidebar" aria-pressed={!menuExpanded}
              aria-label="Compact menu"
              title={menuExpanded ? "Menu inklappen" : "Menu uitklappen"}
              onClick={() => setMenuExpanded((expanded) => !expanded)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <div>
              <div className="eyebrow">MELDKAMERSPEL</div>
              <h1>{selectedLabel}</h1>
            </div>
            {favoritesEnabled && <FavoriteButton name={selectedLabel} selected={pageIsFavorite} disabled={!favoritesReady}
              onClick={() => toggleFavorite(currentPageFavorite)} />}
          </div>
          <div className="topbar-actions">
            {["available", "downloaded"].includes(updateStatus.state) && (
              <button className="button button-primary" disabled={updating} onClick={() => void executeUpdate()}>
                {updateStatus.state === "downloaded" ? "Herstarten en bijwerken" : "Bijwerken"}
              </button>
            )}
            <details className="user-menu" ref={userMenu}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector("summary")?.focus();
                }
              }}>
              <summary className="button button-secondary">
                <span className="user-avatar" aria-hidden="true">{username ? Array.from(username)[0].toLocaleUpperCase("nl-NL") : "U"}</span>
                <span className="user-menu-name" title={userMenuLabel}>{userMenuLabel}</span>
                <span className="user-menu-chevron" aria-hidden="true">▾</span>
              </summary>
              <div className="user-menu-dropdown">
                <div className="user-menu-heading">{hasSessionId ? "Aangemeld" : "Niet aangemeld"}</div>
                {signedIn && (
                  <button onClick={() => {
                    if (userMenu.current) userMenu.current.open = false;
                    setPage("credits");
                  }}>Details</button>
                )}
                {allowed("settings") && <button aria-current={page === "settings" ? "page" : undefined} onClick={() => {
                  if (userMenu.current) userMenu.current.open = false;
                  setPage("settings");
                }}>Instellingen</button>}
                <button aria-current={page === "about" ? "page" : undefined} onClick={() => {
                  if (userMenu.current) userMenu.current.open = false;
                  setPage("about");
                }}>Over de app</button>
                <button disabled={loading || checkingSession || loggingOut} onClick={() => runUserAction(refresh)}>
                  {loading ? "Gegevens ophalen..." : "Gegevens ophalen"}
                </button>
                <button disabled={appInfo?.channel === "test" || ["checking", "downloading", "downloaded", "installing"].includes(updateStatus.state)}
                  title={appInfo?.channel === "test" ? "TST-builds ontvangen geen updates; download een nieuw PR-artifact." : undefined}
                  onClick={() => runUserAction(() => window.mksDashboard.checkForUpdates())}>
                  {appInfo?.channel === "test" ? "Updates niet beschikbaar (TST)" : updateStatus.state === "downloading" ? "Update downloaden..." :
                    updateStatus.state === "checking" ? "Updates controleren..." : "Updates controleren"}
                </button>
                {hasSessionId && (
                  <button className="user-menu-logout" disabled={loading || checkingSession || loggingOut}
                    onClick={() => runUserAction(deleteSession)}>
                    {loggingOut ? "Uitloggen..." : "Uitloggen"}
                  </button>
                )}
              </div>
            </details>
          </div>
        </header>

        <section className="content">
          {error && <div className="notice notice-error" role="alert">{error}</div>}
          {favoritesError && (favoritesEnabled || page === "settings") && <div className="notice notice-error" role="alert">{favoritesError}</div>}
          {favoritesSettingError && <div className="notice notice-error" role="alert">{favoritesSettingError}</div>}
          {vehicleStatusError && (page === "overview" || page === "vehicles" || page === "vehicleUsage" || page === "buildingLocations") &&
            <div className="notice notice-error" role="alert">{vehicleStatusError}</div>}
          {vehicleBuildingError && (page === "overview" || page === "vehicles" || page === "vehicleUsage" || page === "buildingLocations") &&
            <div className="notice notice-error" role="alert">{vehicleBuildingError}</div>}
          {usageError && <div className="notice notice-error" role="alert">{usageError}</div>}
          {page === "about" && <AboutPage appInfo={appInfo} />}
          {refreshSettingError && <div className="notice notice-error" role="alert">{refreshSettingError}</div>}
          {page === "overview" && updateStatus.state !== "idle" && (
            <div
              className={`notice notice-update ${updateStatus.state === "error" ? "notice-error" : ""}`}
              role="status"
            >
              {updateMessage}
            </div>
          )}

          {page === "settings" && currentPageAllowed && (
            <div className="report-page">
            <section className="settings-panel" aria-labelledby="settings-display">
              <div className="settings-heading">
                <h2 id="settings-display">Dashboardinstellingen</h2>
                <p>Pas het vernieuwen van gegevens en de weergave aan.</p>
              </div>
              <div className="settings-option">
                <div className="settings-option-copy">
                  <div className="settings-option-title"><label htmlFor="auto-refresh-toggle">Automatisch vernieuwen</label></div>
                  <p id="auto-refresh-description">Vernieuw je gegevens automatisch tijdens het gebruik van de app. Standaard ingeschakeld.</p>
                </div>
                <input id="auto-refresh-toggle" className="settings-toggle" type="checkbox" checked={autoRefresh}
                  aria-describedby="auto-refresh-description" disabled={!refreshSettingsLoaded}
                  onChange={(event) => changeAutoRefresh(event.target.checked)} />
              </div>
              <form className="settings-option" onSubmit={(event) => { event.preventDefault(); saveRefreshInterval(); }}>
                <div className="settings-option-copy">
                  <div className="settings-option-title">
                    <label htmlFor="refresh-minutes">Gegevens vernieuwen (minuten)</label>
                  </div>
                  <p id="refresh-minutes-description">Haal automatisch je dashboardgegevens op zolang je bent aangemeld. Standaard: 5 minuten.</p>
                </div>
                <div className="welcome-actions">
                  <input id="refresh-minutes" className="session-input" style={{ width: 90 }} type="number" min="1" step="1"
                    aria-describedby="refresh-minutes-description" value={refreshDraft} disabled={!autoRefresh}
                    onChange={(event) => setRefreshDraft(event.target.value)} required />
                  <button className="button button-secondary" type="submit" disabled={!autoRefresh}>Opslaan</button>
                </div>
              </form>
              <div className="settings-option">
                <div className="settings-option-copy">
                  <div className="settings-option-title">
                    <label htmlFor="game-version-select">Spelversie</label>
                  </div>
                  <p id="game-version-description">Kies welke spelversie je gebruikt. Dit bepaalt naar welke server gegevens worden opgehaald.</p>
                </div>
                <select id="game-version-select" className="settings-select" value={gameVersion}
                  aria-describedby="game-version-description" disabled={!refreshSettingsLoaded}
                  onChange={(event) => changeGameVersion(event.target.value as "brandweer" | "politie")}>
                  <option value="brandweer">Brandweer (meldkamerspel.com)</option>
                  <option value="politie">Politie (politie.meldkamerspel.com)</option>
                </select>
              </div>
              <div className="settings-option">
                <div className="settings-option-copy">
                  <div className="settings-option-title">
                    <label htmlFor="favorites-enabled-toggle">Favorieten inschakelen</label>
                  </div>
                  <p id="favorites-enabled-description">Toon favorieten in het zijmenu en sterren bij pagina's en gebouwen. Je opgeslagen favorieten blijven bewaard als je dit uitzet.</p>
                </div>
                <input id="favorites-enabled-toggle" className="settings-toggle" type="checkbox" checked={favoritesEnabled}
                  aria-describedby="favorites-enabled-description" disabled={!favoritesSettingsReady}
                  onChange={(event) => changeFavoritesEnabled(event.target.checked)} />
              </div>
              {(appInfo?.channel === "dev" || appInfo?.channel === "test") && <div className="settings-option">
                <div className="settings-option-copy">
                  <div className="settings-option-title">
                    <label htmlFor="infoblocks-toggle">Infoblocks</label>
                    <span className="settings-badge">Alleen Dev</span>
                  </div>
                  <p id="infoblocks-description">
                    Toon openbare informatie zoals missies, evenementen en POI's, zonder accountkoppeling.
                  </p>
                </div>
                {(appInfo?.channel === "dev" || appInfo?.channel === "test") && (
                  <input id="infoblocks-toggle" className="settings-toggle" type="checkbox"
                    aria-describedby="infoblocks-description" checked={infoblocks} disabled={!settingsLoaded}
                    onChange={(event) => changeSetting("infoblocks", event.target.checked)} />
                )}
              </div>}
              {(appInfo?.channel === "dev" || appInfo?.channel === "test") && (
                <div className="settings-option">
                  <div className="settings-option-copy">
                    <div className="settings-option-title">
                      <label htmlFor="dev-mode-toggle">Dev mode</label>
                      <span className="settings-badge">Alleen Dev</span>
                    </div>
                    <p id="dev-mode-description">
                      Toon Raw API-responses in het menu voor troubleshooting, inclusief de gebruikte URL met afgeschermde SessionID.
                    </p>
                  </div>
                  <input id="dev-mode-toggle" className="settings-toggle" type="checkbox"
                    aria-describedby="dev-mode-description" checked={devMode} disabled={!settingsLoaded}
                    onChange={(event) => changeSetting("dev-mode", event.target.checked)} />
                </div>
              )}
              <div className="settings-footnote">
                Instellingen worden op deze pc onthouden. Huidig vernieuwingsinterval: {refreshMinutes} minuten.
              </div>
            </section>
            <ErrorReportPanel data={data} appInfo={appInfo} lastUpdated={lastUpdated} updateStatus={updateStatus}
              errors={[error, usageError, refreshSettingError]} />
            </div>
          )}
          {showDevMode && page === "rawResponses" && <RawResponsesPage data={data} />}
          {checkingSession && !publicPage && page !== "settings" && page !== "about" && page !== "rawResponses" && (
            <div className="notice" role="status">Opgeslagen SessionID controleren en gegevens ophalen...</div>
          )}
          {(!data || showSessionForm) && !checkingSession && !publicPage && page !== "settings" && page !== "about" && page !== "rawResponses" && (
            <section className="welcome-panel">
              <div className="welcome-icon">M</div>
              <form className="welcome-copy" onSubmit={(event) => { event.preventDefault(); void saveAndRefresh(); }}>
                <span className="eyebrow">{data ? "ACCOUNTINSTELLINGEN" : "JOUW LOKALE DASHBOARD"}</span>
                <h2>{sessionInvalid ? "SessionID verlopen of ongeldig" : data ? "SessionID aanpassen" : "Welkom bij MKS Dashboard Desktop"}</h2>
                <p>
                  Voer de SessionID van Meldkamerspel in.
                </p>
                <UsageRegistrationNotice />
                {hasSessionId && <SavedSessionNotice status={sessionStatus} />}
                <label className="field-label" htmlFor="session-id">Meldkamerspel-SessionID</label>
                <input
                  id="session-id"
                  className="session-input"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Plak hier je SessionID"
                  aria-invalid={sessionInvalid || undefined}
                  aria-describedby={hasSessionId ? "session-status" : undefined}
                  value={sessionDraft}
                  onChange={(event) => setSessionDraft(event.target.value)}
                />
                <SessionIdInstructions />
                <label className="remember-option">
                  <input
                    type="checkbox"
                    checked={rememberSession}
                    onChange={(event) => setRememberSession(event.target.checked)}
                  />
                  <span>Bewaar de SessionID versleuteld op deze pc</span>
                </label>
                <div className="welcome-actions">
                  <button type="submit" className="button button-primary" disabled={loading || loggingOut || (sessionInvalid && !sessionDraft.trim())}>
                    {loading ? "Gegevens ophalen..." : sessionDraft.trim() ? "SessionID opslaan en ophalen" : "Gegevens ophalen"}
                  </button>
                </div>
                <p className="privacy-note">
                  Je SessionID wordt uitsluitend naar meldkamerspel.com gestuurd. Live gegevens vereisen internet.
                </p>
              </form>
            </section>
          )}

          {page === "overview" && data && (
            <>
              {signedIn && <OverviewSummary data={data} username={username} lastUpdated={lastUpdated}
                loading={loading} autoRefresh={autoRefresh} refreshMinutes={refreshMinutes}
                onNavigate={(target) => {
                  if (target === "equipments") setSelectedEquipmentType(null);
                  setPage(target);
                }} onRefresh={() => void refresh()} onSelectVehicleStatus={(status) => showVehiclesForStatus(null, status)} />}
              <div className="section-heading">
                <div>
                  <h2>Gegevensbronnen</h2>
                  <p>Kies een onderdeel om de opgehaalde gegevens te bekijken.</p>
                </div>
              </div>
              <section className="resource-grid">
                {visibleResources.map((resource) => {
                  const result = data[resource.key];
                  return (
                    <button className="resource-card" key={resource.key} onClick={() => setPage(resource.key)}>
                      <span className="resource-icon">{resource.label.slice(0, 1)}</span>
                      <span className="resource-text">
                        <strong>{resource.label}</strong>
                        <small>{!result.ok ? "Niet beschikbaar" : resource.key === "pointsOfInterest" ? "Missies per POI-type" :
                          resource.key === "credits" ? "Accountoverzicht" : resource.key === "allianceInfo" ? "Teamkas en leden" :
                            `${resourceCount(data, resource.key)} items`}</small>
                      </span>
                      <span className="resource-arrow">›</span>
                    </button>
                  );
                })}
              </section>
              <p className="last-updated">
                {lastUpdated ? `Laatst bijgewerkt om ${lastUpdated.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}` : "Nog geen gegevens opgehaald"}
              </p>
            </>
          )}

          {signedIn && currentPageAllowed && <>
          {page === "equipments" && data && <EquipmentsPage result={data.equipments}
            buildingsResult={data.buildings} vehiclesResult={data.vehicles} selectedType={selectedEquipmentType}
            onShowDetails={setSelectedEquipmentType} onBack={() => setSelectedEquipmentType(null)} />}
          {page === "vehicles" && data && <VehiclesSection result={data.vehicles} buildingsResult={data.buildings}
            selectedType={selectedVehicleTypeId} gameVersion={gameVersion} onShowDetails={setSelectedVehicleTypeId}
            selection={vehicleStatusSelection} onSelectionChange={changeVehicleStatusSelection}
            buildingSelection={vehicleBuildingSelection} onBuildingSelectionChange={changeVehicleBuildingSelection}
            onResetFilters={resetVehicleFilters}
            filterError={[vehicleStatusError, vehicleBuildingError].filter(Boolean).join(" ")}
            onBack={() => setSelectedVehicleTypeId(null)} />}
          {page === "vehicleUsage" && data && <VehicleUsagePage result={data.vehicles} onSelectStatus={showVehiclesForStatus} />}
          {page === "buildings" && data && <BuildingsPage result={data.buildings} />}
          {page === "buildingLocations" && data && <BuildingLocationsPage result={data.buildings}
            vehiclesResult={data.vehicles} equipmentsResult={data.equipments} gameVersion={gameVersion}
            selectedBuildingId={selectedBuildingId} onSelectBuilding={setSelectedBuildingId}
            favoriteBuildingIds={favoriteBuildingIds}
            onToggleFavorite={favoritesEnabled && favoritesReady ? (building) => {
              if (dataGameVersion !== gameVersion) {
                setError("Vernieuw eerst de gegevens voor de gekozen spelversie om gebouwfavorieten op te slaan.");
                return;
              }
              if (building.id === undefined) {
                setError("Dit gebouw heeft geen ID en kan niet als favoriet worden opgeslagen.");
                return;
              }
              toggleFavorite({ kind: "building", id: building.id, gameVersion, name: building.name || `Gebouw ${building.id}` });
            } : undefined}
            onShowVehicleDetails={(type) => {
              if (!changeVehicleBuildingSelection(null)) return;
              if (!changeVehicleStatusSelection({ mode: "exclude", statuses: [] })) return;
              setSelectedVehicleTypeId(type);
              setPage("vehicles");
            }}
            onShowEquipmentDetails={(type) => {
              setSelectedEquipmentType(type);
              setPage("equipments");
            }} />}
          {page === "allianceBuildings" && data && <BuildingsPage result={data.allianceBuildings} alliance />}
          {page === "progressdata" && data && <ProgressPage data={data} />}
          {page === "credits" && data && <AccountPage result={data.credits} />}
          {page === "allianceInfo" && data && <AlliancePage result={data.allianceInfo} />}
          {page === "schoolings" && data && <SchoolingsPage result={data.schoolings} />}
          {page === "allianceSchoolings" && data && <SchoolingsPage result={data.allianceSchoolings} alliance />}
          {page === "specializations" && data && <BuildingDetailsPage result={data.buildings} kind="specializations" />}
          {(page === "hospitals" || page === "cells") && data && <BuildingDetailsPage result={data.buildings} kind={page} />}
          {(page === "teamHospitals" || page === "teamCells") && data &&
            <BuildingDetailsPage result={data.allianceBuildings} kind={page === "teamHospitals" ? "hospitals" : "cells"} alliance />}
          </>}
          {showInfoblocks && <>
          {page === "creditComparison" && <CreditsPage />}
          {page === "suggestions" && <SuggestionsPage />}
          {page === "awards" && <AwardsPage />}
          {page === "missions" && data && <MissionsPage result={data.missions} />}
          {page === "seasonalEvents" && data && <EventsPage result={data.missions} />}
          {page === "plannedMissions" && data && <PlannedMissionsPage result={data.missions} />}
          {page === "largeAllianceMissions" && data && <AllianceMissionsPage result={data.missions} />}
          {page === "allianceEvents" && data && <AllianceEventsPage result={data.allianceEvents} missionsResult={data.missions} />}
          {page === "pointsOfInterest" && data && <POIPage result={data.missions} />}
          {page === "information" && data && <InformationPage result={data.missions} />}
          {publicPage && page !== "awards" && page !== "creditComparison" && page !== "suggestions" && !data &&
            <div className="empty-state">Klik op Gegevens ophalen om de openbare missiegegevens te laden. Een SessionID is hiervoor niet nodig.</div>}
          </>}
        </section>
        <footer className="app-footer">
          <span>
            Versie {appInfo?.version ?? "…"} · {appInfo?.channel === "test" ? "TST" : appInfo?.channel === "dev" ? "Dev" : "Stable"}
          </span>
        </footer>
      </main>
    </div>
  );
}

function resourceCount(data: DashboardData, key: DashboardResourceKey): number | string {
  const result = data[key];
  if (key === "schoolings" || key === "allianceSchoolings") {
    const parsed = read(result, schoolingRecords);
    return parsed.ok ? parsed.value.length.toLocaleString("nl-NL") : "—";
  }
  return result.ok ? recordsFrom(result.data).length.toLocaleString("nl-NL") : "—";
}

export default App;
