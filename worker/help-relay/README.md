# Help relay

A small Cloudflare Worker between the **Get personalized help** form (on the results page and help.html) and the team's
Discord (optionally Google Chat too). The site is static, so it can't hold a webhook URL: anyone who
reads the page source could post to the channel or delete the webhook. The Worker keeps the URL secret
and checks each request first (allowed origin, size, field limits, a spam-trap field, a rate limit).

Free tier is plenty (100,000 requests a day).

## Set up (once)

1. **Discord webhook.** In your server: channel settings → Integrations → Webhooks → New Webhook. Pick
   the channel (a private one, e.g. `#help-requests`), then **Copy Webhook URL**.
2. **Cloudflare account** (free): <https://dash.cloudflare.com/sign-up>.
3. **Deploy** from this folder:

   ```bash
   cd worker/help-relay
   npx wrangler login
   npx wrangler secret put DISCORD_WEBHOOK_URL     # paste the webhook URL
   npx wrangler deploy
   ```

   The last command prints the Worker's URL, like `https://specrecs-help.<your-subdomain>.workers.dev`.
4. **Point the site at it:** put that URL in `src/help/endpoint.ts` (`HELP_ENDPOINT`), commit and push.
   The form appears on the results page once `HELP_ENDPOINT` is set.

**Google Chat (optional):** in a Google Chat space (Google Workspace only): Apps & integrations →
Webhooks → Add, copy the URL, then `npx wrangler secret put GOOGLE_CHAT_WEBHOOK_URL` and deploy again.
Both can be set; a request is sent to each. Google Chat gets the summary only (no build links: they're
too long for a chat message).

## What arrives

A message with the visitor's contact, question, survey answers, current parts (upgrades) and each build's
total, plus a `builds.txt` attachment with every build's parts and a link that opens it on the site.
Mentions are disabled, so `@everyone` in a message does nothing.

## Testing

`npm test` covers the checks and the message format (`test/help/help.test.ts`). To try it end to end,
run the site with `npm run dev` (http://localhost:5173 is an allowed origin), set `HELP_ENDPOINT` to the Worker's
URL, and send a request from the results page.

If the webhook is ever leaked or abused: delete it in Discord, make a new one, and run
`npx wrangler secret put DISCORD_WEBHOOK_URL` again. No change to the site is needed.
