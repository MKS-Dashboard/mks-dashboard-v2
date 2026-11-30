# Ontwikkeling en onderhoud

Deze handleiding bevat technische informatie voor ontwikkelaars en beheerders. Voor installatie en dagelijks gebruik, zie de [README](README.md).

## Lokaal ontwikkelen

De app gebruikt Electron, React en TypeScript en is gebaseerd op [MKS Dashboard voor het web](https://github.com/MKS-Dashboard/mks-dashboard.github.io/tree/dev). Voor ontwikkeling heb je Node.js 24 met npm nodig.

Voer in de repository uit:

```powershell
npm.cmd ci
npm.cmd run dev
```

Stop de dev-app met **Ctrl+C** in de terminal. Start daarna opnieuw met `npm.cmd run dev`. Herstart na wijzigingen aan het main-proces om zeker te zijn dat de nieuwe code wordt gebruikt.

Wijzigingen aan React-componenten worden meestal met Fast Refresh bijgewerkt zonder de appstatus te verliezen. Houd exports van gewone functies en waarden buiten componentbestanden, zodat Fast Refresh deze kan herkennen. Wijzigingen aan gedeelde code kunnen alsnog een paginavernieuwing veroorzaken; na wijzigingen aan het main-proces of preloadscript is een herstart nodig.

### Problemen met npm op Windows

Als PowerShell meldt dat `npm.ps1` niet mag worden uitgevoerd, gebruik dan `npm.cmd` zoals hierboven. Hiervoor hoef je het PowerShell-uitvoeringsbeleid niet te wijzigen.

Bij de melding **Electron uninstall** kan de Electron-binary ontbreken. Herstel de installatie met:

```powershell
npm.cmd rebuild electron
npm.cmd run dev
```

## Tests en builds

De [tsconfig.json](tsconfig.json) koppelt voor de IDE de afzonderlijke Node- en rendererprojecten. Gedeelde compileropties staan in [tsconfig.base.json](tsconfig.base.json); de renderer gebruikt JSX via [tsconfig.web.json](tsconfig.web.json). Blijft VS Code na een configuratiewijziging oude JSX-fouten tonen, voer dan **TypeScript: Restart TS Server** uit via het opdrachtpalet.

**Over de app > Het project in cijfers** toont een telling die de Vite-configuratie bij elke start/build berekent. [project-stats.ts](scripts/project-stats.ts) telt broncodebestanden in `src`, `scripts`, `install`, `build` en broncode/configuratie in de repositoryroot. TS, TSX, JS, JSX, MJS, CJS, CSS, HTML, C#, PowerShell en NSIS worden geteld, evenals JSON-bestanden in `src/renderer/src/data` en submappen. Niet-lege regels inclusief commentaar tellen mee; overige JSON, documentatie, dependencies en buildoutputs niet. De telling wordt in de rendererbundle opgenomen en vereist geen bronbestanden op de pc van de eindgebruiker.

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run dist -- --publish never
```

De installer verschijnt in [release](release). `npm.cmd run dist` voert ook de typecontrole en appbuild uit.

PR-artifacts zijn afzonderlijke **MKS Dashboard TST**-installers met een eigen app-ID en gegevensmap, naast Stable en Beta. Hun versienummer en bestandsnaam bevatten `tst` en het Actions-runnummer. TST heeft dezelfde Dev-functies als Beta en wordt voor gebruiksregistratie als Beta behandeld. TST-builds ontvangen geen automatische of handmatige app-updates; download een nieuw artifact om een nieuwere PR-build te testen. Verschillende TST-builds gebruiken dezelfde TST-installatie en kunnen elkaar vervangen. De installatieoptie om handmatig een andere map te kiezen blijft beschikbaar: selecteer daarbij nooit de map van Stable of Beta.

Gebruik voor gerichte tests de bestaande Node-testrunner, bijvoorbeeld:

```powershell
node --test scripts\desktop-pages.test.mjs
```

## Gegevens en authenticatie

Equipment wordt als accountgegevens opgehaald via `/api/equipments`, met dezelfde cookie-authenticatie als voertuigen. De pagina gebruikt `equipment_type` voor catalogusnamen; `vehicle_id` en `assigned_vehicle_id` worden afzonderlijk getoond. Onbekende typen blijven zichtbaar en worden in het errorrapport vermeld. Equipmentnamen staan in [equipments.json](src/renderer/src/data/equipments.json); gebouwen en voertuigen worden gekoppeld aan de al opgehaalde accountgegevens.

De aparte pagina **Gebouwlocaties** onder het menu **Gebouwen** toont alle eigen locaties. Via **Details** toont elk eigen gebouw de voertuigen met dat gebouw als standplaats en het equipment met dat gebouw als opslaglocatie (`building_id`). De pagina **Gebouwen** behoudt alleen het geaggregeerde overzicht. Equipment wordt niet extra opgenomen op basis van een voertuigkoppeling; `vehicle_id` en `assigned_vehicle_id` blijven afzonderlijk zichtbaar. De lijsten gebruiken de bestaande responses, zijn doorzoekbaar en sorteerbaar en bieden toegang tot de voertuig- en equipmenttypedetails. Bij het openen van voertuigtypedetails wordt het statusfilter gereset zodat gekoppelde voertuigen niet door een eerder filter worden verborgen. Voertuig-ID's bieden ook een knop om het voertuig in de browser te openen. Lege lijsten en ontbrekende of ongeldige gegevens worden apart gemeld. Teamgebouwen krijgen geen inventaris: de account-endpoints leveren geen volledige teaminventaris.

Voertuiggebruik toont per voertuigtype de verdeling van de zichtbare statuscodes (`fms_show`) uit `/api/vehicles`. Bekende codes worden als statusnamen weergegeven; onbekende codes en ontbrekende statussen worden apart meegeteld. Het overzicht gebruikt de laatst opgehaalde voertuiggegevens en ververst samen met de rest van het dashboard. De instellingen en de keuze tussen balken en cirkeldiagrammen worden lokaal onthouden. Verborgen statussen worden niet in de verdeling opgenomen; het weergegeven aantal laat dan ook het oorspronkelijke totaal zien.

Hulpdiensten worden afgeleid uit de categorieën in de meegeleverde voertuig-, groeps- en waardenbestanden. Nieuwe categorieën verschijnen automatisch met hun eigen naam en een neutrale opmaak; bestaande categorieën behouden hun vertrouwde naam en kleur. `RWS` en `Rijkswaterstaat` worden als dezelfde hulpdienst behandeld.

Eigen en teamziekenhuizen en cellen tonen vanaf 80% bezetting **Bijna vol** en bij 100% **Vol**, met tekst en een waarschuwingskleur. De grens gebruikt de ongeronde bezetting. Deze meldingen staan ook bij de betreffende balken en cirkels op Progressdata, maar niet bij scholen. Nul capaciteit toont **Geen capaciteit**, niet 0% of een deling door nul. Bezetting boven de berekende capaciteit of zonder capaciteit wordt afzonderlijk gemarkeerd; ontbrekende of ongeldige bronnen blijven foutmeldingen en worden niet als lege capaciteit weergegeven. De bezetting blijft gebaseerd op de bestaande capaciteitsberekening.

Het voertuigenoverzicht en de voertuigdetails delen een lokaal bewaard statusfilter op basis van `fms_show`. De voertuigdetails tonen de status per voertuig. Een klik op een status in een diagram of legenda opent de bijbehorende voertuigdetails en filtert uitsluitend op die status; met **Alles tonen** wordt het filter gereset. Dit filter staat los van de weergave-instellingen van voertuiggebruik.

Standplaatsen zijn binnen het filter ingedeeld in inklapbare gebouwtypen uit de gebouwcatalogus, inclusief kleine varianten. Onbekende typen behouden hun typenummer; locaties zonder beschikbare gebouwgegevens staan onder **Gebouwtype onbekend**. Zoeken doorzoekt zowel de locatienaam en het ID als het gebouwtype en klapt overeenkomende groepen automatisch uit.

Daarnaast delen beide voertuigweergaven een lokaal bewaard standplaatsfilter op basis van `building_id`. Het instellingenicoon opent een pop-up met het status- en standplaatsfilter; een badge toont hoeveel filtergroepen aangepast zijn. Hetzelfde icoon en dezelfde pop-upopmaak worden gebruikt voor de instellingen van **Voertuiggebruik** en **Progressdata**. De groepen zijn standaard ingeklapt en tonen een selectiesamenvatting; er kan steeds een groep worden uitgeklapt. Lange lijsten scrollen binnen de groep, terwijl de zoekbalk en selectieacties erbuiten blijven. Wijzigingen worden direct toegepast; sluiten kan via **Sluiten**, Escape of een klik buiten het venster. De toetsenbordfocus blijft binnen de pop-up en keert na sluiten terug naar het instellingenicoon. De zoekbalk voor voertuigen blijft buiten de pop-up. Het doorzoekbare standplaatsfilter ondersteunt meerdere standplaatsen en **Standplaats onbekend** voor voertuigen zonder gebouw-ID. Niet-opgeloste gebouw-ID's blijven als afzonderlijk gebouw selecteerbaar; bij een mislukte gebouwenbron wordt dat expliciet gemeld. **Niets selecteren** maakt de selectie leeg; **Alles tonen** heft alleen het betreffende filter op. De opties blijven onafhankelijk van het statusfilter beschikbaar. Bij navigatie vanuit een voertuiggebruikdiagram of vanuit de gebouwinventaris wordt het standplaatsfilter gereset, zodat eerder gekozen locaties de gevraagde voertuigen niet verbergen.

Het instellingenicoon op **Overzicht** laat gebruikers de statistiekkaarten afzonderlijk aan- en uitzetten. **Voertuigen**, **Gebouwen**, **Credits** en **Coins** blijven standaard zichtbaar. Optioneel zijn **Equipment**, **Vrije ziekenhuisbedden**, **Vrije cellen**, **Lopende opleidingen**, **Vrije klaslokalen** en **Bezette klaslokalen** beschikbaar. Capaciteit en opleidingen betreffen alleen eigen locaties; lopende opleidingen tellen uitsluitend records met `running: true`. Vrije capaciteit wordt per locatie op minimaal nul begrensd en daarna opgeteld, zodat overbezetting op een locatie geen vrije plaatsen elders wegneemt. Overbezetting blijft expliciet vermeld. De kaarten openen de bijbehorende pagina; klaslokalen verwijzen naar **Progressdata**.

Een aparte instellingengroep **Voertuigen per status** biedt een kaart per zichtbare voertuigstatus (`fms_show`), met dezelfde namen als het voertuigenoverzicht. Bekende statussen zijn ook zonder voertuigen selecteerbaar; onbekende codes en ontbrekende statussen worden apart aangeboden. Een opgeslagen status blijft zichtbaar met nul voertuigen als die niet meer voorkomt. Klikken opent het voertuigenoverzicht voor alleen die status en heft een eerder standplaatsfilter op. Opslagfouten bij die navigatie worden op de startpagina gemeld.

Onder **Volgorde** kunnen alle geselecteerde statistiekkaarten, inclusief statuskaarten, met **Omhoog** en **Omlaag** worden verplaatst. De volgorde wordt samen met de selectie lokaal opgeslagen. **Standaardvolgorde** herstelt alleen de volgorde en behoudt de geselecteerde kaarten. Nieuw ingeschakelde kaarten verschijnen achteraan; **Alles tonen** behoudt de volgorde van bestaande kaarten. Bij een opslagfout verandert de volgorde niet. **Standaard herstellen** onderaan het venster herstelt zowel de vier oorspronkelijke kaarten als hun oorspronkelijke volgorde.

De geselecteerde kaarten worden lokaal bewaard in `mks-overview-statistics`, ook na navigeren of herstarten. Een eerdere selectie in `mks-overview-hidden-statistics` blijft behouden; nieuwe kaarten staan daarbij standaard uit. **Alles tonen** en **Niets selecteren** werken per instellingengroep. Alle kaarten uitzetten toont een lege-selectiemelding zonder de overige startpagina te verbergen. Het venster gebruikt dezelfde opmaak en bediening als de andere pagina-instellingen. Lees- en schrijffouten worden zichtbaar gemeld; een mislukte opslag wijzigt de zichtbare selectie niet. Ontbrekende of ongeldige bronnen tonen bij ingeschakelde kaarten **Niet beschikbaar** met een foutmelding, niet een misleidende nul.

De instellingenvensters van **Overzicht**, **Voertuigen** (inclusief typedetails), **Voertuiggebruik** en **Progressdata** bieden onderaan **Standaard herstellen**. Deze knop herstelt alle bewaarde instellingen van die pagina en laat het venster open. Overzicht toont daarna uitsluitend de vier oorspronkelijke kaarten, zonder statuskaarten; Voertuigen toont alle statussen en standplaatsen; Voertuiggebruik toont alle hulpdiensten, typen en statussen in de normale weergave; Progressdata toont alle resource- en schooldiagrammen in de normale weergave, inclusief lege diagrammen. Zoektermen en instellingen van andere pagina's blijven behouden. De standaardinstellingen worden lokaal opgeslagen. Bij een opslagfout blijft de vorige selectie actief; reeds geschreven waarden worden teruggezet. Een mislukte terugzetpoging wordt apart in de foutmelding vermeld.

Pagina's en eigen gebouwlocaties kunnen via een ster als favoriet worden opgeslagen. **Favorieten** staat bovenaan het zijmenu; de ster verwijdert een favoriet weer. De selectie blijft lokaal bewaard in `mks-favorites`. Paginafavorieten volgen de bestaande aanmeld- en Dev/infoblockbeperkingen. Gebouwfavorieten zijn gescheiden per spelversie en openen direct de gebouwinventaris; de gewone navigatie naar **Gebouwlocaties** opent de lijst. Actuele gebouwnamen worden uit de opgehaalde gegevens gebruikt. Een verdwenen gebouw blijft verwijderbaar en geeft bij openen een expliciete melding. Lees- en schrijffouten worden zichtbaar gemeld; een mislukte opslag wijzigt de selectie niet.

Via **Instellingen > Favorieten inschakelen** kan de functie worden uitgezet. Dit verbergt zowel het favorietenmenu als de sterren bij pagina's en gebouwen, zonder opgeslagen favorieten te verwijderen. De schakelaar staat standaard aan en wordt lokaal bewaard in `mks-favorites-enabled`; bij een opslagfout blijft de vorige instelling actief en verschijnt een melding.

Er kunnen maximaal drie favorieten worden opgeslagen, voor pagina's en gebouwen samen en over beide spelversies. Een vierde toevoegen geeft een melding en wijzigt de opgeslagen selectie niet. Eventueel eerder opgeslagen extra favorieten blijven behouden en verwijderbaar, met een melding om de selectie terug te brengen tot drie.

Na wisselen van spelversie moeten de gegevens eerst worden vernieuwd voordat gebouwfavorieten kunnen worden geopend of opgeslagen, zodat oude gebouwgegevens niet met de andere spelversie worden gecombineerd.

Gameverzoeken worden in het Electron-main-proces lokaal uitgevoerd en zijn alleen-lezen. De app gebruikt geen MKS-proxy.

- De account-endpoints staan in [src/shared/contracts.ts](src/shared/contracts.ts); verzoeken worden uitgevoerd in [src/main/index.ts](src/main/index.ts).
- Accountgebonden verzoeken sturen de SessionID via de `Cookie`-header als `_session_id`. De SessionID staat niet in de URL. Bij een fout wordt niet teruggevallen op een URL-parameter.
- Openbare gameverzoeken en verzoeken naar GitHub bevatten geen SessionID.
- Redirects worden niet automatisch gevolgd, zodat authenticatie niet met een redirect wordt doorgestuurd.
- Een SessionID moet een geldige cookie-waarde zijn. Ongeldige invoer wordt geweigerd voordat deze wordt opgeslagen of verstuurd.
- Optioneel wordt de SessionID versleuteld opgeslagen via Electron `safeStorage`, met de Windows-beveiliging. Stable en Beta hebben afzonderlijke instellingen en opgeslagen sessies.

De app is afhankelijk van de beschikbaarheid en voorwaarden van de [Meldkamerspel-API](https://www.meldkamerspel.com/api-infos). Deel geen SessionID in logs, tests, screenshots of issues.

## Probleemonderzoek

### Gebruiksregistratie

Na het ophalen van geldige accountgegevens uit `/api/userinfo` registreert het main-proces gebruik via `POST https://piet2001-mks.hf.space/users/log`. De payload is `{ "userid": 12345, "username": "ExampleUser", "versie": "2026.11.01.15.40", "beta": true }`. De identiteit komt uit `user_id` en `user_name`; `versie` is de weergegeven appversie. `beta` is `true` voor Beta en lokale ontwikkeling, en `false` voor Stable, zodat de backend de juiste tabel kan kiezen. De registratie ontvangt geen SessionID, cookies of overige spelgegevens; redirects worden niet gevolgd. Een versie-update wijzigt de bestaande daglimiet niet.

Een HTTP 2xx-respons geldt als succes. De backend bepaalt `firstUse` en `lastUse`. Na succes wordt per userid de kalenderdag in `Europe/Amsterdam` bewaard in `user-usage-days.json` in de appgegevensmap; namen worden lokaal niet in dit bestand opgeslagen. Herstarten, uitloggen en opnieuw aanmelden wissen de daglimiet niet. Gelijktijdige registraties in hetzelfde main-proces worden achter elkaar uitgevoerd. Na een netwerk- of HTTP-fout kan de volgende gegevensverversing opnieuw proberen. Registratiefouten worden afzonderlijk getoond en blokkeren het dashboard niet.

Deze limiet geldt per installatie, niet wereldwijd: Stable en Beta, meerdere pc's of verwijderde appgegevens kunnen extra registraties veroorzaken. De backend moet zelf per userid en dag dedupliceren en rate limiting toepassen. De client kan geen accountbezit bewijzen. Bij een opslagfout na een succesvolle POST blijft de dag in het geheugen gemarkeerd, maar kan na herstart een extra registratie optreden.

De app informeert gebruikers op het aanmeldscherm, via **Gebruikersmenu > Over de app** en in de README over automatische registratie. De melding **De app verzamelt gebruiksgegevens** heeft uitklapbare **Meer details**. Dit is informatie, geen toestemmingsmechanisme of vastgestelde rechtsgrond. Leg ook de rechtsgrond, bewaartermijn, toegangsbeveiliging en afhandeling van verwijderingsverzoeken vast.

### Errorrapport

Via **Instellingen > Genereer error rapport** wordt een momentopname gemaakt van foutstatussen en de laatst opgehaalde gegevens. Het rapport vermeldt onbekende voertuigtypen, gebouwtypen en specialisaties, verwerkingsfouten, mislukte gegevensverzoeken, updatefouten en overige waargenomen appfouten. Die laatste kunnen inmiddels zijn opgelost.

Dit werkt in Stable en Beta en doet geen extra API-verzoeken. Nog niet opgehaalde bronnen kunnen niet worden beoordeeld. Volledige responses worden niet opgenomen en SessionID-parameters in foutmeldingen worden afgeschermd. Controleer het rapport op overige gevoelige informatie voordat je het deelt. Waargenomen fouten worden alleen in het geheugen bewaard en bij uitloggen gewist.

### Raw API-responses

Beta gebruikt intern het **Dev**-kanaal. Via **Instellingen > Dev mode** wordt de pagina **Raw API-responses** beschikbaar. Deze optie staat standaard uit en is niet beschikbaar in Stable.

De pagina toont de laatst opgehaalde responses zonder extra verzoeken of opslag op schijf. Verzoek-URL's bevatten geen SessionID; de authenticatieheader wordt niet getoond. Responses kunnen wel account- en teamgegevens bevatten: controleer de inhoud voordat je deze deelt.

### Automatisch vernieuwen

Het standaardinterval voor gamegegevens is vijf minuten. Automatisch ophalen gebeurt alleen met een actieve sessie; handmatig ophalen begint het interval opnieuw. Bij uitschakelen blijft het ingestelde interval bewaard. Dit mechanisme staat los van de controle op app-updates.

## Gamecatalogus

De vaste JSON-catalogi blijven in [src/renderer/src/data](src/renderer/src/data), per gegevenssoort opgesplitst. Rekenregels blijven in de app. Cataloguswijzigingen worden via een nieuwe appversie verspreid.

De uitgangsgegevens komen uit de [webapp op commit 8ec5374](https://github.com/MKS-Dashboard/mks-dashboard.github.io/tree/8ec537480f00a71c583c8fc3513426d2cacde021/src/Lists). Behoud bestaande ID's, controleer verwijzingen tussen de bestanden en voer na wijzigingen `npm.cmd test` en `npm.cmd run build` uit.

Openbare missiegegevens komen uit [Missionfiles-All-Versions](https://github.com/Piet2001/Missionfiles-All-Versions); suggesties uit de issues van de webapp.

### Dagelijks voorstel voor gebouwgegevens

De automatische planning van de [gebouwcatalogusworkflow](.github/workflows/update-buildings.yml) is tijdelijk uitgeschakeld. De workflow vergelijkt bij handmatig starten de catalogus op `dev` met de [Nederlandse gebouwgegevens van lss-information](https://github.com/lss-information/lss-information.github.io/blob/main/gameversions/nl_NL/nl_NL-Data/buildings.json). Een in GitHub uitgeschakelde workflow moet eerst weer worden ingeschakeld voordat handmatig starten mogelijk is.

Bij verschillen opent of vernieuwt de workflow één PR vanaf `automation/update-buildings` naar `dev`. Alleen namen en ontbrekende gebouw-ID's worden bijgewerkt. Bestaande telregels en verwijzingen blijven behouden; gebouwen worden nooit verwijderd. Nieuwe typen tellen standaard alleen fysieke gebouwen. Controleer hun telregels en eventuele kleine varianten voordat je de PR samenvoegt. De namen in de bron worden letterlijk overgenomen, dus ook bestaande naamverschillen worden voorgesteld.

Ongeldige brongegevens laten de workflow expliciet mislukken. Bij wijzigingen worden tests en de typecontrole uitgevoerd. Er wordt niet automatisch samengevoegd. Gebruikers krijgen de bijgewerkte catalogus bij een volgende apprelease.

Voor de dagelijkse planning moet deze workflow op de **default branch** van GitHub staan; alleen toevoegen aan `dev` activeert de planning niet als `main` de default branch is. Schakel onder **Settings > Actions > General > Workflow permissions** ook **Allow GitHub Actions to create and approve pull requests** in. De workflow gebruikt `GITHUB_TOKEN`: hierdoor starten andere workflows op de automatisch gemaakte PR niet vanzelf. De updateworkflow voert daarom zelf tests en typecontrole uit; voor aanvullende PR-checks is eventueel een apart GitHub App-token nodig.

Lokaal vergelijken zonder bestanden te wijzigen:

```powershell
node scripts\update-buildings.mjs --dry-run
```

Zonder `--dry-run` schrijft het script voorgestelde wijzigingen naar de lokale gebouwcatalogus.

### Voertuigen en equipment

De automatische planning van de [aanvullende catalogusworkflow](.github/workflows/update-extra-catalogs.yml) is eveneens tijdelijk uitgeschakeld. Bij handmatig starten maakt deze aparte PR's naar `dev` voor `vehicles` en `equipments`, vanaf `automation/update-vehicles` en `automation/update-equipments`. Dezelfde GitHub Actions-permissies als voor gebouwen gelden. Om de dagelijkse planning te herstellen, voeg je aan beide workflows weer `schedule` met cron `0 6 * * *` toe op de default branch en schakel je ze zo nodig weer in op GitHub.

Bronnen zijn [Vehicles.json](https://raw.githubusercontent.com/lss-information/lss-information.github.io/refs/heads/main/gameversions/nl_NL/nl_NL-Data/Vehicles.json) en [equipments.json](https://raw.githubusercontent.com/lss-information/lss-information.github.io/refs/heads/main/gameversions/nl_NL/nl_NL-Data/equipments.json). Alleen ontbrekende ID's en gewijzigde namen worden voorgesteld; bestaande records worden niet verwijderd. Voertuigomschrijvingen en categorieën blijven behouden. Nieuwe voertuigen krijgen lege omschrijvingen en categorieën, die je vóór samenvoegen handmatig beoordeelt en aanvult.

Lege voertuigomschrijvingen worden daarna aangevuld uit het [kostenoverzicht van MeldkamerspelGameTeam](https://github.com/MeldkamerspelGameTeam/Blog/blob/main/Kostenoverzichtv2/Scripts/Data/voertuigen.json), uitsluitend wanneer de bijgewerkte voertuignaam exact overeenkomt met `afkorting`. Bestaande niet-lege omschrijvingen blijven behouden. Er wordt niet op vergelijkbare namen gekoppeld; equipmentrecords uit deze bron worden niet als voertuigen toegevoegd. Als een van de bronnen ongeldig of onbereikbaar is, wordt geen gedeeltelijke catalogusupdate geschreven.

De [equipmentcatalogus](src/renderer/src/data/equipments.json) bevat alleen ID's en namen voor de equipmentpagina. De update-PR stelt ontbrekende bron-ID's en gewijzigde namen voor; overige bronvelden worden niet geïmporteerd.

Lokaal controleren zonder wijzigingen:

```powershell
node scripts\update-extra-catalogs.mjs vehicles --dry-run
node scripts\update-extra-catalogs.mjs equipments --dry-run
```

## Releases

Na een geslaagde releasepublicatie worden automatisch de nieuwste **10 Stable-releases en 10 Beta-releases** bewaard, op basis van het versienummer. Oudere releases, hun downloadbestanden en bijbehorende Git-tags worden verwijderd. Conceptreleases en releases met onbekende tagformaten worden niet opgeruimd.

- **Beta:** een push naar `dev` publiceert automatisch een prerelease.
- Bij een push naar `dev` geeft de [issueworkflow](.github/workflows/next-release.yml) open issues uit commitberichten met `Closes #16`, `Fixes #16` of `Resolves #16` automatisch het label `next release`. Het label wordt zo nodig aangemaakt. Dit gebeurt onafhankelijk van de releasebuild en sluit het issue niet; GitHub sluit het bij opname in de standaardbranch. Het label blijft daarna staan. Verwijzingen naar andere repositories en pull requests worden overgeslagen.
- **Stable:** een push naar `main`, bijvoorbeeld na een merge, publiceert automatisch een release na een geslaagde test en build. Handmatig een tag van `main` publiceren in het formaat `vYYYY.MM.DD.HH.MM` blijft mogelijk.
- Stable-tags worden automatisch gegenereerd als `vYYYY.MM.DD.HH.MM`. Als een tag voor de huidige minuut al bestaat, wacht de versievoorbereiding tot de volgende minuut.
- Beta-tags gebruiken `vYYYY.MM.DD.HH.MM-beta`. Versietijden gebruiken `Europe/Amsterdam`, inclusief zomer- en wintertijd.
- De [installerworkflow](.github/workflows/windows-installer.yml) test en bouwt op Linux met Wine. Handmatig starten maakt een testartifact, geen release.
- [Dependabot](.github/dependabot.yml) stelt afhankelijkheidsupdates voor; deze worden niet automatisch samengevoegd.

De app controleert bij het starten en vervolgens iedere vier uur op updates. Stable ontvangt uitsluitend Stable-updates; Beta uitsluitend Beta-updates. Downloaden en installeren gebeurt pas na een expliciete gebruikersactie, niet bij normaal afsluiten.

## Kleine installers onderhouden

De kleine installers staan in [install](install); volledige installers staan in GitHub Releases. Elke kleine installer zoekt bij het starten de nieuwste release binnen zijn eigen kanaal. Een normale apprelease vereist daarom geen nieuwe kleine installer.

Na wijzigingen aan [Bootstrap.cs](install/Bootstrap.cs) of het logo bouw je op Windows beide installers opnieuw:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-bootstrap.ps1
```

Neem beide vernieuwde executables samen met de bronwijzigingen op in de repository. De [bootstrapworkflow](.github/workflows/bootstrap-installer.yml) bouwt en test, maar commit de executables niet automatisch.

De update-herstart-hook kun je na een installerbuild afzonderlijk testen:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\test-installer-restart.ps1
```

Deze test gebruikt een tijdelijke testapp en wijzigt geen bestaande installatie.
