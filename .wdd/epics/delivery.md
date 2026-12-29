---
epic: "delivery"
name: "Project merge policy and resumable delivery"
review_mode: "delegated"
status: "planned"
---

# Samlet mandat til Dennis · WDD delivery

**Forslag til ejerregistrering.** Grundlaget er WDD `9776dae`. Planrevisionen med
disse specifikationer bliver mandatets base. Arbejdet foregår på
`codex/merge-policy` i boringreliability/wdd med én samlet PR mod `main`.
Planen aktiverer ingen automatisk levering.

## Beslutning og omfang

Dennis godkender ét mandat for alle fem wards og accepterer siden den konkrete
samlede leverance. Codex skriver tests og implementation. Opus vurderer Red
og Carbon vurderer Gold uafhængigt via deres eksisterende CLI'er. Denne epic
bruger recorded, hvor identiteter er erklærede. Signeret review skal fortsat
virke som hidtil. Ingen aktør kan overtage en andens godkendelse.

- Generel WDD-funktion med projektvalg i `.wdd/config.json`. Manglende
  `merge_policy` betyder `manual`. Eneste andet valg er `after_acceptance`.
  Valget er uafhængigt af reviewform. Fejl i konfigurationen blokerer levering.
- Med `manual` udsteder WDD aldrig en automatisk merge. Det eksisterende
  menneskestyrede flow fortsætter. Denne WDD-epic ændrer ikke selv sin
  projektindstilling. Ingen implicit selvaktivering under udvikling.
- Med `after_acceptance` må Codex integrere godkendte korrektioner i den
  udpegede epic-gren inden for mandatet efter krævede reviews og kontroller.
  Kun den accepterede, samlede leverance kan gå til hovedgrenen. Et
  korrektionsmandat kan aldrig fungere som accept af hele epicen.
- Pledge skal senere anvende `after_acceptance`. Aktiveringen er et separat
  projekttrin. Ingen læsning af Pledge som testafhængighed, ændring af Pledge,
  projektspecifik kode, nye konti, nøgler, faktureringsændringer, ændrede
  beskyttelsesregler, publicering eller produktionsmerge som test.
- Håndhævelse gælder WDD's leveringsveje. Eksterne aktører med direkte
  skriveret styres fortsat af repositoryets egne regler.

## Kontrolkæde

| Ward | Ansvar | Obligatorisk bevis |
|---|---|---|
| [delivery-001](../wards/delivery/ward-001.md) | Projektvalg og mandat | Standard, gyldige valg, fejl og ingen omgåelse |
| [delivery-002](../wards/delivery/ward-002.md) | Accepteret indhold | Signeret og recorded, manipulation, ny accept |
| [delivery-003](../wards/delivery/ward-003.md) | Integration og GitHub | Flyttet kilde eller destination, blokeret PR, korrektion |
| [delivery-004](../wards/delivery/ward-004.md) | Genoptagelse og efterkontrol | Afbrydelse, parallelle forsøg, leveringsstop og genopretning |
| [delivery-005](../wards/delivery/ward-005.md) | CLI, dokumentation og samlet forløb | Isoleret ende-til-ende-test og bagudkompatibilitet |

Wards udføres sekventielt. [Reviewplanen](delivery.review.json) fastlægger
filgrænser, roller, testkommandoer og sammenligningsgrundlag. Kun angivne
produkt- og testfiler samt WDD's normale registreringer må ændres efter
mandatet. Bevar `.wdd/CONTEXT.md`, alle tidligere godkendelser, signaturer,
afvisninger og historik. Ingen nye runtime-pakker.

De to hjælpeprogrammer i `.wdd/` er kun til denne epics egne kontroller
og reviewertransport. De er en del af den fastlagte base og må ikke ændres
under ward-arbejdet. Brug Node 24, låste udviklingsafhængigheder og en separat
WDD-runtime på `9776dae` til at håndhæve denne epic. Kandidaten må ikke
godkende sine egne ændringer. Kør først modelkald efter kontrol af aktivt
abonnement og faktureringsvej. Hold reviewpakker fri for credentials.
Ved afbrudt eller ugyldigt svar bevares evidensen, og fasen forbliver åben.

Den automatiske mergevej skal kunne bevise, at de verificerede revisioner
stadig gælder ved selve merge-operationen. Hvis en platform ikke kan sikre
det, skal WDD rapportere blokeringen. Der må ikke anvendes et ubeskyttet
skrivekald som erstatning. Afklar dette tidligt i delivery-003 og eskalér,
hvis en sikker løsning kræver nye tilladelser eller ændrede projektregler.

## Drift og eskalering

Codex håndterer almindelige fejl, regressioner og afvisninger uden ekstra
ejertrin. Reproducer, ret, gentest og indhent nye afgørelser gennem WDD.
Revieweren klassificerer. Strengeste relevante krav gælder. Kun ren
`insufficient_coverage` kan anvende eksisterende sammenligning mod godkendt
base med uændret implementation, ændrede tests, ny Red og ny Gold.
Manglende evidens giver ingen genvej. Ingen omklassificering af gamle afvisninger.

Stop for mandatoverskridelse, ændret acceptkriterium, principielt valg,
historikrisiko eller et fastlåst forløb uden en ny forsvarlig rettelse.
Ved gentagne identiske fejl uden fremdrift fremlægges årsag, forsøg,
evidens og nødvendigt valg. Ingen uendelige gentagelser. Ved utilgængelig
reviewer eller opbrugt kvote afventes tilgængelighed. Følg [AGENTS.md](../../AGENTS.md)
for inkluderet forbrug og eksisterende kreditter. Ingen køb, automatisk
optankning, særskilt API-afregning eller betalt fallback.

Efter accept kræver rettelser til leverancen ny ejeraccept. Flytter kun
destinationen sig, gentages integrationskontrollen. Efter fejlet efterkontrol
må årsagen undersøges og rettelser forberedes, men automatisk levering er
spærret på tværs af projektet. Ingen automatisk rollback under dette mandat.

## Acceptkriterier for hele epicen

- Hver ward kræver en reel fejlet adfærdstest, Opus-godkendelse, frosne tests,
  implementation, positive, negative, regression og smoke, dernæst Carbon.
  Timeout, signal, manglende værktøj og byggefejl er aldrig gyldig Red.
- Kør TypeScript-build og hele testsuiten ved integration. Alle 241 eksisterende
  tests og samtlige nye tests skal bestå uden fejl, skips, TODO eller afbrudte
  kørsler. Bevar dækningskrav til signerede og recorded forløb og retries.
- Brug rigtige midlertidige Git-repositories og en kontrolleret GitHub-dobbelt
  med observerbare kald. Verificér både fravær af ulovlige skrivekald og
  resultatet på disken. Ingen netværkskrav for testene og ingen levende tokens.
- Forelæg Dennis integrationsrevision, indholdsidentitet, diff, reviewhistorik,
  kontroller, begrænsninger og PR. Efter ejeraccept følges den godkendte
  leveringsproces med aktuel GitHub-status, merge-commit og ny fuld verifikation.
  Rapportér forældre, endelig revision og sporbarhed. Ingen squash, rebase,
  force push, regelomgåelse eller automatisk sletning af historik.
