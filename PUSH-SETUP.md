# Meldingen bij uitgeschakeld gsm-scherm (eenmalig instellen)

Een browser kan niet naar Supabase blijven luisteren als het scherm uit is. Daarom stuurt de
server de melding (Web Push). Dit moet je één keer instellen.

## 1. VAPID-sleutels maken
```
npx web-push generate-vapid-keys
```
Je krijgt een **Public Key** en een **Private Key**. De private key blijft geheim.

## 2. Public key in de app
Zet in `../../.env.local` (of in de omgevingsvariabelen van je hosting, bv. Netlify/Vercel):
```
VITE_VAPID_PUBLIC_KEY=<public key>
```
Bouw en deploy de site opnieuw.

## 3. Database
Voer `supabase/migrations/20261013120000_push_subscriptions.sql` uit in de Supabase SQL-editor
(of draai `supabase/setup-alles.sql` opnieuw als je die gebruikt).

## 4. Edge function
```
supabase functions deploy send-push --no-verify-jwt
supabase secrets set VAPID_PUBLIC_KEY=<public key> VAPID_PRIVATE_KEY=<private key> VAPID_SUBJECT=mailto:jouw@mailadres.be
```
Optioneel: `supabase secrets set WEBHOOK_SECRET=<zelf-gekozen-geheim>` en voeg in stap 5 een header
`x-webhook-secret` met dezelfde waarde toe.

## 5. Database Webhook
Supabase Dashboard → Database → Webhooks → *Create a new hook*:
- Table: `klj_orders`, Events: **Insert**
- Type: *Supabase Edge Functions* → function `send-push`, method POST

## 6. Op elk toestel (host en keuken)
1. Open de site, log in en tik op het **belletje** → toestemming geven.
2. Tik nog eens op het belletje: de testmelding zegt of "ook met uitgeschakeld scherm" aan staat.
3. **Android (Chrome):** werkt direct. Zet batterij-optimalisatie voor Chrome op "Onbeperkt" als
   meldingen te laat komen.
4. **iPhone/iPad:** eerst Delen → "Zet op beginscherm", dan de app vanaf het icoon openen en pas
   dan het belletje gebruiken (iOS 16.4 of hoger).

## Goed om te weten
- Pushmeldingen gebruiken het standaard-meldingsgeluid van de gsm. Het eigen geüploade geluid
  speelt enkel als de app open is; een webpagina mag geen geluid afspelen terwijl het scherm uit is.
- Staat de app open en zichtbaar, dan meldt de app het zelf (met je eigen geluid) en blijft de
  pushmelding weg.
