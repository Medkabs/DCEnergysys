# Configurer Cloudflare TURN pour les appels
to read 
Les appels essaient d'abord une connexion directe entre participants. Si le réseau la bloque, Cloudflare TURN relaie le média WebRTC. Le navigateur ne reçoit que des identifiants temporaires; la clé permanente reste côté serveur.

## Configuration initiale

1. Dans le tableau de bord Cloudflare, ouvrir **Realtime → TURN Server** et créer une clé TURN de production.
2. Copier son identifiant (`uid`) et son secret. Le secret ne sera plus visible après la création de la clé.
3. Dans **Supabase → Project Settings → Edge Functions → Secrets**, définir :
   - `CLOUDFLARE_TURN_KEY_ID` : identifiant de la clé TURN Cloudflare.
   - `CLOUDFLARE_TURN_API_TOKEN` : secret de cette clé TURN (pas un jeton API général Cloudflare).
4. Déployer l'Edge Function :

   ```sh
   supabase functions deploy turn-credentials
   ```

Ne placez pas le secret Cloudflare dans une variable `VITE_*`, dans le code source, ou dans un fichier suivi par Git. Ne publiez que l'identifiant et le secret d'une clé TURN, jamais un jeton Cloudflare général. `CLOUDFLARE_TURN_KEY_SECRET` est également accepté comme nom alternatif.

L'Edge Function exige une session Supabase valide et un profil actif. Elle génère des identifiants TURN d'une durée de 24 heures à la demande. Si l'appel à Cloudflare échoue, l'application avertit l'utilisateur et tente encore une connexion directe.

## Quota

La tarification Cloudflare Realtime indique que les premiers **1 000 GB d'egress par mois** sont gratuits, partagés entre SFU et TURN; au-delà, le tarif affiché est de **0,05 $/GB**. Les appels directs ne passent pas par TURN; seuls les flux relayés y consomment du trafic. Vérifiez la tarification Cloudflare en vigueur avant le déploiement :
[Cloudflare Realtime pricing](https://developers.cloudflare.com/realtime/sfu/platform/pricing/).
