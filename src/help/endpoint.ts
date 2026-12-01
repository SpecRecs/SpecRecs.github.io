// The help relay's URL (worker/help-relay, deployed to Cloudflare Workers). Empty until it's deployed: the
// results page then shows no help form. Not a secret: the relay holds the Discord webhook, not the site.
export const HELP_ENDPOINT = "https://specrecs-help.specrecs.workers.dev";
