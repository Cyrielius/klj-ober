# Databasewijzigingen vóór de nieuwe code

## Idempotente order-synchronisatie

De app gebruikt `client_order_id` om te voorkomen dat een order dubbel wordt
aangemaakt wanneer Supabase de order opslaat maar de bevestiging onderweg verloren
gaat.

- Bestaande database: voer `migrations/20261226100000_order_idempotency.sql` één
  keer uit in de Supabase SQL-editor vóór je de bijbehorende websitecode deployt.
- Nieuwe of volledig opnieuw ingerichte database: `setup-alles.sql` en
  `UPDATE-SUPABASE.sql` bevatten deze kolom en index al.

De migratie voegt alleen een nullable kolom en een gedeeltelijke unieke index toe;
bestaande bestellingen worden niet aangepast of verwijderd.

## Offlinegrenzen

- Een oberpagina die al openstaat kan nieuwe bestellingen tijdelijk lokaal bewaren.
  De keuken en host zien die pas nadat de verbinding terug is.
- De lokale wachtrij staat in de browseropslag van dat toestel. Wis geen sitegegevens
  zolang er nog bestellingen wachten.
- Statuswijzigingen, productbeheer, keukenclaims en het synchroniseren van statistieken
  vereisen internet. Bij een langere storing gebruik je de afgesproken papieren reserve.
