---
epic: "lineage"
name: "Verify the accepted assembly after the PR 3 merge"
review_mode: "delegated"
status: "planned"
---

# Mandat til Dennis · Assembly efter merge

## Formål og fast grundlag

Ret den lokale assembly-verifikation i én [ward](../wards/lineage/ward-001.md)
under en selvstændig [reviewplan](lineage.review.json). Kontrollen forudsatte
lineær historik. Efter [PR #3](https://github.com/boringreliability/wdd/pull/3)
bestod 364 af 376 tests. Alle 12 fejl ramte samme kontrol af forældre.
Den oprindelige assembly-kørsel standsede før testene. De 26 assembly-tests
bestod på den accepterede anden forælder med præcis samme Git-træ.

| Binding | Git-objekt |
|---|---|
| Merge på main | f01412c6b5f78b1f471d3354ccf3a97e3911a3db |
| Første forælder, tidligere main | 9776daede52cd1c479491242fa176f70c31ce939 |
| Anden forælder, assembly-accept | c01e0247f432e47ffd51d5001c34ef4641a3bd1c |
| Fælles træ for merge og anden forælder | 839913461091d2c0b510403a229e4174d9e8134f |
| Accepteret assembly-integration | daa87dcb81302526f3e86d6ae31ff738f2fd0027 |
| Delivery-accept | fb450a4d47fa2c533179fd07bd987e3b81874250 |
| Reintegration-accept | af8ae7347d0a80f8ddbd0900c8a76b7582da46ca |
| Arkiv for første assembly-forløb | 24fbcd6ce0c7b0abf19dec4e1d5956d759080060 |
| Ekstern kontrollant | d94ca78e19f31a3ea0076eb79a09c864cd853ea7 |

## Grænser og roller

Planrevisionen på codex/assembly-lineage skal være direkte barn af f01412c.
Dennis godkender mandat og senere integrationsrevision særskilt. Codex
skriver tests og rettelse. Opus vurderer Red og Carbon vurderer Gold via
uafhængige CLI-kald. Recorded-identitet er erklæret uden kryptografisk bevis.
Kun den fastlåste eksterne WDD-version styrer forløbet. Brug Node 24.24.0
og låste afhængigheder. Følg AGENTS.md ved hvert modelkald. Kontrollér
abonnement og betalingsvej uden hemmeligheder eller betalte prøvekald.
Kun inkluderet kvote og eksisterende abonnementskreditter. Ingen køb,
automatisk optankning, faktureringsændringer, API-afregning eller betalt
fallback. Afvent tilgængelighed ved manglende reviewer eller opbrugt kvote.

Efter godkendelse må kun tools/assembly/verify.mjs, de tre angivne tests
i tools/lineage og normale nye WDD-registreringer for lineage ændres.
Registreringer omfatter wardens status, nye reviewfiler, snapshot og
genereret PROGRESS.md. Frys begge lineage-hjælpere, plan og wardens
faglige indhold. Ingen ændring af eksisterende tests, andre værktøjer,
produktkode, workflows, konfiguration, tidligere mandater eller evidens.
Ingen generel udvidelse af mergepolitikken. Ingen ændringer af Pledge.

## Aflevering

- Bevar alle 39 tidligere kvitteringer, ni afvisninger og én genåbning
  byte for byte samt alle originale commits, filtilstande og arkivgrenen.
  Genverificér de tre accepter på deres oprindelige revisioner med den
  eksterne kontrollant. Bevar også den særskilte invalidation-accept.
- Kræv reproducerbar Red, uafhængig godkendelse før implementering og
  selvstændig Gold. Kun revieweren klassificerer afvisninger. Følg
  strengeste relevante krav. Kun ren insufficient_coverage kan udløse
  sammenligning mod mandatets base med uændret implementation.
- Ved regression og afsluttende integration kræves TypeScript-build,
  uændret assembly-kørsel med 350 + 26 beståede tests og alle nye tests.
  Ingen fejl, skips, TODO eller afbrydelser. Bevar tidsgrænsen på 300
  sekunder pr. WDD-kontrol. Registrér præcis revision og træ.
- Håndtér almindelige fejl inden for mandatet. Forelæg ændret grundlag,
  principielle valg, fastlåste forløb eller risiko for tab af historik.
  Rapportér evidens, diff, testresultater og begrænsninger til Dennis.
  Stop før endelig ejeraccept.

Ingen rollback, push, rigtig merge, deployment eller automatisk genåbning
af levering. Projektet forbliver i manual. Efterkontrollen af main står
fortsat som fejlet. En senere særskilt autoriseret levering kræver en
ny fuld efterkontrol på den faktiske main-revision.
