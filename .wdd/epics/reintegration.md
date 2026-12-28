---
epic: "reintegration"
name: "Append fresh integration reports for correction deliveries"
review_mode: "delegated"
status: "planned"
---

# Mandat til Dennis · Genintegration af korrektionsgrene

## Grundlag

Én selvstændig korrektion af [reviewfundet på WDD PR #3](https://github.com/boringreliability/wdd/pull/3#discussion_r5077463512).
Arbejd på `codex/correction-reintegration` fra den accepterede delivery-gren
ved `fb450a4d47fa2c533179fd07bd987e3b81874250`. Bevar integrationen
`ed89eee426f7adea95f53737431c283d949e6912`, ejeraccepten og hele historikken
uændret. Denne planrevision er det nye mandats base.

En committet korrektionsrapport mangler med vilje en separat ejerkvittering.
Efter en tilladt ændring af eksempelvis PROGRESS.md rammer en ny integration
fejlen `cannot overwrite committed evidence`. Det forhindrer også indsamling
af ny evidens til ejerstyret genopretning. Bevar forbuddet mod overskrivning.

## Roller og rammer

Dennis godkender mandat og samlet resultat. Codex er forfatter. Opus
godkender Red og Carbon godkender Gold uafhængigt via den fastlagte
reviewtransport. Brug recorded med erklærede identiteter. Verificér både
signed og recorded i isolerede projekter. Den eksterne WDD-kontrollant
er fastlåst til `d94ca78e19f31a3ea0076eb79a09c864cd853ea7`. Kandidaten
må aldrig godkende egen udvikling. Node 24, låste afhængigheder og
AGENTS.md gælder, inklusive kontrol af abonnement før modelkald.
Ingen særskilt API-afregning, betalt fallback, køb eller automatisk optankning.

Kun [reintegration-001](../wards/reintegration/ward-001.md) og stierne i
[reviewplanen](reintegration.review.json) samt normale nye WDD-registreringer.
Hjælpeprogrammerne i planen fastlåses ved mandatet. Ingen ændring af
delivery-epicen, tidligere tests, journal, leveringsregler, projektindstillinger,
eksterne konti, Pledge eller øvrig frameworkfunktionalitet. Denne WDD-epic
forbliver i manual. Ingen automatisk levering, publicering eller merge.

## Krav og aflevering

Dokumentér den konkrete fejl på uændret kode, opnå Red, implementér og
indhent ny Gold. Følg WDD ved afvisninger og bevar alle beslutninger.
Kun revieweren klassificerer. Strengeste relevante krav gælder. Kun ren
insufficient_coverage kan udløse sammenligning mod mandatets base uden
kodeændring. Eskalér ændret mandat, principielle valg og fastlåste forløb.

Kræv TypeScript-build, alle 332 eksisterende tests og samtlige nye tests
uden fejl, skips, TODO eller afbrydelser. Regression og integration kører
med op til tre samtidige testfiler under kontrollantens normale tidsgrænse.
Efterprøv delivery-accepten på dens oprindelige revision med den eksterne
kontrollant. Forelæg diff, evidens, integration og resterende begrænsninger
for Dennis. Afvent særskilt ejeraccept af korrektionen. Ændringer af den
samlede delivery-leverance kræver fortsat ny integration og ejeraccept.
