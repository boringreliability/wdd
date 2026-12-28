---
epic: "assembly"
name: "Verify the combined WDD delivery for PR #3"
review_mode: "delegated"
status: "planned"
---

# Samlet integrationsmandat for WDD PR #3

## Beslutning og afgrænsning

Dennis godkender denne plan og foretager senere en særskilt endelig accept
af den samlede leverance på den præcise integrationsrevision. Én selvstændig
ward [assembly-001](../wards/assembly/ward-001.md) kontrollerer sammenhængen
mellem to allerede accepterede leverancer. Den genåbner ingen af dem.
Reviewplanen er [assembly.review.json](assembly.review.json).

Arbejd lokalt på codex/delivery-assembly i eget worktree. Planrevisionen
skal være direkte barn af den kontrollerede [PR #3](https://github.com/boringreliability/wdd/pull/3).
Følgende Git-objekter er faste.

| Grundlag | Revision |
|---|---|
| PR-hoved | a4ee375c8dcd49b6ad1b89917c7b8441097acb53 |
| PR-træ | 168db59140d01b5ec4504fa6e72ddad2d2a51124 |
| Første forælder, delivery-accept | fb450a4d47fa2c533179fd07bd987e3b81874250 |
| Oprindelig delivery-integration | ed89eee426f7adea95f53737431c283d949e6912 |
| Anden forælder, reintegration-accept | af8ae7347d0a80f8ddbd0900c8a76b7582da46ca |
| Oprindelig reintegration-integration | 53a163a1f7fdbaa2ed0995c6a641c5506cd1e13d |
| Observeret main | 9776daede52cd1c479491242fa176f70c31ce939 |
| Ekstern WDD-kontrollant | d94ca78e19f31a3ea0076eb79a09c864cd853ea7 |

## Arbejdsgang

Codex skriver tests og kontrol. Opus godkender Red uafhængigt. Carbon
godkender Gold uafhængigt. Begge skal afgive reelle recorded-afgørelser
via planens CLI-adapter. Identiteter er erklærede uden kryptografisk bevis.
Kontrollér login, kvote og betalingsvej før kald efter AGENTS.md. Brug kun
inkluderede kvoter og eksisterende abonnementskreditter. Ingen køb,
automatisk optankning, særskilt API-afregning eller betalt fallback.
Vent på fornyelse ved opbrugt kvote. Utilgængelig reviewer blokerer.

Kun den eksterne kontrollant må styre dette forløb. Brug Node 24.24.0 og
låste afhængigheder. Frys planfiler, .wdd/assembly-check.mjs og
.wdd/assembly-review.mjs ved mandatet. Efter mandatet er kun de fire
angivne filer i tools/assembly, wardens WDD-status, nye assembly-evidensfiler,
wardens snapshot og genereret PROGRESS.md tilladt. Ingen ændringer i
produkt, andre tests, tidligere planer, historik, projektkonfiguration,
kontrollant, Pledge eller øvrige projekter. Ingen push, merge, ændring af
PR-status eller automatisk levering. Projektet forbliver i manual.

## Acceptkriterier

- Verificér begge tidligere accepter på deres oprindelige revisioner med
  den eksterne kontrollant. Bevar samtlige oprindelige artefakter, herunder
  afvisninger og genåbninger. Kontrollér alle 29 + 4 kvitteringer og
  indholdet maskinelt som specificeret i warden.
- Kør TypeScript-build og de 350 eksisterende tests separat fra alle nye
  tests ved både regression og integration. Højst tre samtidige testfiler,
  uændret WDD-tidsgrænse, ingen fejl, skips, TODO eller afbrydelser.
- Ved afvisninger gælder WDD, uændret historik og de strengeste relevante
  krav. Kun revieweren klassificerer. Kun ren insufficient_coverage kan
  udløse sammenligning mod mandatets base uden kodeændringer. Håndtér
  almindelige fejl autonomt. Forelæg fastlåste forløb, principielle valg
  og mandatændringer for Dennis.
- Kontrollér PR-hoved, destination og åbne indvendinger igen før aflevering.
  Ny destination kræver ny integrationskontrol. Ændret grundlag kræver
  afklaring. Ændret accepteret leverance kræver ny ejeraccept.
- Forelæg Dennis samlet diff, commit, træ, historik, reviewafgørelser,
  testresultater, begrænsninger og acceptkommando. Den nye WDD-rapport
  skal binde assembly-revisionen og dens træ til det faste PR-grundlag.
  Bevar de to tidligere accepter særskilt. Ingen automatisk godkendelse.
