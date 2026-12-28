# Peary's Poker Palace
Private play-chip Texas Hold'em for 2–6 seats. No real money.

## Deploy on Render
1. Create a private GitHub repository. Upload the contents of this folder (package.json must be at repository root).
2. In Render create a Web Service connected to that repository. Runtime Node, build command `npm install`, start command `npm start`. Leave root directory blank. Choose an instance plan. Deploy.
3. Open the Render URL and select your family name (or enter a guest name). Everyone joins the same shared family table automatically; no invitation codes are needed. The first player is host and can add computer players or remove seats between hands. Deal cards once everyone has arrived. Players arriving during a hand automatically retry until the hand finishes.
4. Voice is off by default; each player can enable it with the Voice button next to the table number.

## Local testing
Run `npm install`, then `npm test`, then `npm start`; visit http://localhost:3000 in separate browser profiles or tabs.

## Limitations
Game and session scores are held in server memory; restart or redeploy clears them. Refresh or choose the same name again in the same browser to reclaim a reserved seat while the server is running. Disconnected seats are held for 90 seconds, after which they are released (and an unfinished active player folds when necessary). An explicit departure releases the seat immediately between hands; host control passes to another connected player when needed. A table is reset when its last human seat is released. No permanent database or account authentication; share the family game URL only with intended players. Peary is a photo portrait with spoken commentary, not a fully animated character. Bot strategy uses sampled equity and personality-specific decisions from its own cards and the public board. Automated multiplayer integration tests cover a full six-seat hand.

## Art Deco welcome screen
The welcome screen uses original generated lounge art, a Peary portrait based on her original photograph, an original club crest, and original instrumental jazz. Jazz is lobby-only, may require a first click in browsers that block autoplay, offers a play/pause control and fades out when a player enters the game. The welcome screen remains separate from the in-game table talk and poker rules.


## Intelligent opponents and table talk

Tex, Professor Chips and Lady Luck have different poker strategies, speaking styles
and voices. All three can sit with Brad, Jarrett and Quinn (six seats). The host
can choose Quiet, Occasional (default), or Lively under Table talk settings.
Everyone sees the same comments; each device controls its own spoken audio.

Without an API key, computer opponents still play, remember completed hands at
the current table, and select from 72 context-matched prerecorded character remarks (24 per opponent). A recording never repeats for the same character within a table session; when suitable unused recordings run out, the character remains quiet.
The UI labels these comments as recorded voices, not live generative AI. The browser is never asked to synthesize an opponent’s voice; if playback fails, captions remain visible. Peary’s dealer and the character audio share a device-local speech queue so they take turns speaking. When any connected human enables Voice, computer opponents wait roughly 1.7–5.2 seconds (based on the length of the preceding announcement); otherwise the original fast 0.9-second turns remain. The game never waits indefinitely for a browser speech engine. During rapid human actions the queue may skip stale routine announcements rather than interrupt a sentence or accumulate a long backlog. Peary normally states the action without commentary; her 35 occasional, event-matched quips are limited to one per hand and never repeated at the same table. This is independent of the other characters’ recorded remarks.

### Enable original AI dialogue and natural voices on Render

1. Create an OpenAI API project and enable API billing (a ChatGPT subscription
   does not include API usage). Create a project API key at
   https://platform.openai.com/api-keys. Keep it secret.
2. In the existing Render service's Environment page, add two server-side
   environment variables:
   - `OPENAI_API_KEY`: your project API key. **Do not put this in GitHub,
     the browser, a public file, or chat.**
   - `POKER_AI_ACCESS_CODE`: choose a separate, random family access code of at
     least 12 characters. This is not the OpenAI API key.
3. Save and redeploy. Create the table, add computer players, expand Table talk
   settings, and enter the family access code once as the host to enable AI at
   that table. Players can turn on Voice individually.

The server uses OpenAI's Chat Completions audio model `gpt-audio-1.5` for short,
spontaneous comments and distinct synthetic voices. The model can be overridden
with `POKER_AI_MODEL` if an audio-compatible replacement is needed. Text and audio
are produced in the same request. Only public game context and recent comments
are sent; no deck, unseen cards, invitation codes, identity tokens, or keys are
included in the model prompt. API calls never determine actions or delay turns.
Voice captions persist for the table, but audio is transmitted as an event and
not saved. API errors, slow responses or exhausted request limits use appropriate recorded
comments instead. AI-generated voices are disclosed in the UI.

The default API call limit is 100 requests per UTC day per running server, set
with `POKER_AI_DAILY_LIMIT` (1–300). This is a request count, not a guaranteed
dollar budget; it resets on process restart. In addition there are cooldowns,
per-hand limits, a concurrency limit, and a short output limit. Set your own
OpenAI spending notifications and limits. The AI feature is opt-in per table
to protect the API from unauthenticated public visitors. No paid service is
provisioned automatically.

### Memories

Every table keeps the last 24 completed hand summaries in RAM. After AI is
unlocked, family-only tables (Brad, Jarrett, Quinn, Colton, Cade plus the computer
characters) also share a bounded archive of 40 public hand summaries across
tables; hands with guest names are not archived globally. On other tables,
memory stays within that table. The characters can recall recent results, bold
raises and all-ins without seeing private cards. Hosts can clear table memory
(and, when authorized, the shared family archive).

By default, all memories reset when the Render process restarts. For optional
durable memory, attach a Render persistent disk to the existing service
(requires a paid disk-capable plan), mount at `/var/data`, and set
`POKER_MEMORY_FILE=/var/data/poker-memory.json`. Without a persistent disk,
Render's filesystem may be erased during a restart/redeploy. No paid plan or
disk is added automatically. See https://render.com/docs/disks.

### Tests

`npm install` followed by `npm test` runs evaluator and side-pot tests,
lobby tests, a six-player Socket.IO game, and tests for the three voices,
authorization, budget, API fallback, prompt privacy, stale responses, memory
and bot decision legality. AI responses are mocked in tests; real API audio
requires the configured billing-enabled API project.
