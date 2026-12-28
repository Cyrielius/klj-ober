# KLJ Bestelsysteem (ober)

Bestel- en keukensysteem voor KLJ-avonden: obers nemen bestellingen op aan tafel, de keuken (drank en eten) werkt ze af, en de host beheert sessies, producten, boxen, statistieken en back-ups. Alles draait in de browser (Vite + React + TypeScript + Tailwind) met Supabase als databank.

## Rollen en toestellen

| Rol | Toestel | Wat |
| --- | --- | --- |
| **Ober** | gsm | Aanmelden met naam + sessiecode (of QR), bestellingen opnemen, opvolgen en afronden |
| **Keuken (drank of eten)** | computer of tablet | Bestellingen van de eigen keuken claimen en afronden, timers (eten), bar-bestellingen |
| **Beheer (host)** | computer | Sessie, producten, boxen, keukenpersoneel, statistieken, instellingen, afsluiten + back-up |

- Op een **gsm** bestaat enkel de ober-flow. Het keukenscherm is te breed voor een telefoon: een keuken-QR die op een gsm gescand wordt, opent automatisch de ober-aanmelding met dezelfde sessiecode en een korte uitleg.
- De **host** start een sessie vanuit **Beheer** of hervat een bestaande sessie met sessiecode + PIN. De PIN staat niet in de sessierij zelf; enkel de host kan hem via een RPC opvragen.

## Bestelstatus (juiste flow)

Een bestelling heeft drie statussen:

| Status | Label | Wanneer |
| --- | --- | --- |
| `pending` | **Verzonden** | De ober verstuurt de bestelling; ze staat klaar voor de keuken. |
| `completed` | **Afgerond** | De keuken duidt de bestelling als klaar aan (één klik op **Klaar**). De ober kan ze ook zelf afronden als de keuken ze vergat (met waarschuwing “Keuken overslaan?”). |
| `cancelled` | **Geannuleerd** | De ober of host annuleert de bestelling (met reden). Geannuleerde bestellingen tellen nooit mee in omzet of statistieken. |

- Er is **geen aparte “Klaar”-status** meer: de keuken rondt de bestelling direct af (`completed`). Oude rijen met de vroegere status `done` worden bij het inladen als `completed` behandeld.
- Een bestelling met drank én eten wordt in **twee rijen** opgeslagen (één per keuken) met dezelfde `group_id`. De ober ziet ze als één kaart; de status van de groep is *open* zolang minstens één deel nog `pending` is.
- Terugzetten van een afgeronde bestelling kan altijd: ze gaat terug naar `pending` en komt opnieuw bij de keuken terecht.
- Afrekenen met **vakjes**: de waarde per vakje stel je in per sessie; elk product heeft een automatisch aantal vakjes of een vast aantal (`vakjes_override`).
- **Boxen** bundelen meerdere producten onder één knop. Bij het bestellen wordt de box uitgeklapt naar de onderdelen (met de korting verdeeld in de prijs), zodat elke keuken elk onderdeel apart ziet.
- **Bar-bestellingen** (enkel op het drank-keukenscherm) staan op tafel `Bar` en zijn meteen `completed`; ze tellen niet mee voor de zuipbeker.

## Offline en idempotentie

- Een bestelling die offline (of bij een netwerkfout) verstuurd wordt, komt in een lokale wachtrij (`klj_pending_orders`) en wordt later automatisch gesynchroniseerd.
- Elke bestelling krijgt een `client_order_id`. De databank heeft daarop een unieke index (`20261226100000_order_idempotency.sql`), zodat een herhaalde poging nooit een dubbele bestelling oplevert.
- Statuswijzigingen, productbeheer, keukenclaims en statistieken vereisen internet.

## Meldingen en geluid

- Geluid (beep/chime/ding/alert of eigen MP3) en systeemmeldingen stel je per scherm in via de bel- en luidsprekerknop in de kopbalk. Voorkeuren worden lokaal per toestel bewaard.
- Web Push (ook met uitgeschakeld scherm) is optioneel en vraagt een VAPID-sleutel en de edge function `send-push`: zie `PUSH-SETUP.md`.

## Printen

- **Thermische bonprinter** via WebUSB of WebSerial (ESC/POS-bytes, logo als raster).
- **Dymo-labelprinter** via `@thermal-label/labelwriter-web`.
- Zonder directe printer valt de bon terug op een afdrukbaar browservenster (pop-ups toestaan).
- QR-codes voor ober/keuken en de bon worden afgedrukt vanuit **Beheer → Instellingen** of bij de bestelling.

## Kleurthema

Licht/donker per toestel, zie `THEMA-INSTELLING.md`.

## Eerste keer opzetten

1. **Omgevingsvariabelen** in `../../.env.local` (of in de deploy-instellingen):
   ```
   VITE_SUPABASE_URL=...
   VITE_SUPABASE_ANON_KEY=...
   # optioneel voor pushmeldingen:
   VITE_VAPID_PUBLIC_KEY=...
   ```
2. **Databank**: voer de migraties uit de map `supabase/` in volgorde uit, of gebruik `supabase/setup-alles.sql` + `supabase/UPDATE-SUPABASE.sql` voor een nieuwe databank. Nodig na een bestaande installatie:
   - `supabase/migrations/20261210120000_member_security.sql` (lidmaatschap, RLS, PIN-RPC, rate limit) — zie `supabase/BEVEILIGING.md`
   - `supabase/migrations/20261226100000_order_idempotency.sql` (idempotente bestellingen) — zie `supabase/MIGRATIES.md`
3. **Anonieme aanmelding** aanzetten in Supabase (Authentication → Sign In / Providers → Anonymous sign-ins), anders kan de app niet verbinden.
4. `npm install`, daarna `npm run dev` (lokaal) of `npm run build` (deploy).

## Projectstructuur

- `src/screens/` — de schermen: `StartScreen`, `WaiterEntry`/`WaiterDashboard`, `NewOrder`, `KitchenEntry`/`KitchenScreen`, `HostEntry`/`HostDashboard`
- `src/components/` — herbruikbare UI (OrderCard, modals, AdminModals, Stats, Receipt, NotificationBell, …)
- `src/lib/` — datalaag en helpers: `db.ts` (Supabase-queries/RPC's), `utils.ts` (status, boxen, sortering, geluid), `offline.ts`, `printer.ts`, `alerts.ts`, `notifications.ts`, `theme.tsx`, `useRealtime.ts`, `useLiveSession.ts`
- `supabase/` — migraties, beveiligings- en pushuitleg
- `public/` — iconen, manifest, service worker (`sw.js`)

## Controle

```
npm run typecheck
npm run lint
npm run build
```
