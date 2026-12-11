# Beveiliging van de datalaag

## Eenmalig instellen

1. **Anonieme aanmelding aanzetten** in Supabase → Authentication → Providers → Anonymous sign-ins.
   Elk toestel krijgt zo één vaste, anonieme identiteit. Zonder dit kan de app niets lezen of schrijven.
2. **Migratie uitvoeren**: open `supabase/migrations/20261210120000_member_security.sql`
   in de Supabase SQL Editor en voer het volledige bestand uit. Opnieuw uitvoeren mag.
3. Daarna is de oude situatie weg: geen enkele tabel is nog publiek leesbaar of schrijfbaar.

## Wat er verandert

- Een sessie is enkel leesbaar/schrijfbaar voor toestellen die lid zijn van die sessie
  (`klj_session_members`). De quiz leest via twee read-only RPC's op sessiecode.
- De PIN staat in `klj_session_secrets`; geen enkele client kan die tabel lezen.
  De host vraagt de PIN op via `klj_get_session_pin`.
- Aanmelden gaat via `klj_join_session` (code + PIN voor host, code voor ober/keuken)
  met een rate limit van 15 pogingen per 10 minuten per toestel.
- Een sessie aanmaken gaat via `klj_create_session`; de host wordt meteen lid.
- Een toestel dat eerder meedeed, hervat automatisch: de anonieme sessie en het
  lidmaatschap blijven bewaard in de browser.

## Oude clients

Een toestel dat nog een oude versie van de app in de cache heeft, kan na de migratie
niets meer lezen. Laat iedereen de pagina verversen (of de PWA opnieuw openen).
