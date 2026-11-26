# Lab 16: agentul iese din chat

Deep Agents hands-on, automatizare și API keys. Firul roșu rămâne TaskFlow: o notă de lansare nouă pornește redacția, un om aprobă când are timp, postarea se programează și se publică o singură dată, iar fiecare consumator are cheia lui, cu buget.

| Demo             | Unde                      | Ce arată                                                                                                                                                                               |
| ---------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Redacția      | `/redactie`               | subagenți declarați (researcher pe model ieftin, writer cu skill-ul SEO), fișiere comune, permissions (cu bifa «fără interdicția pentru /publicat/», pentru contrast), consum pe model |
| 2. Code Analyzer | `/code-analyzer`          | `LocalShellBackend` și tool-ul `execute`, pe o copie a proiectului, cu mediu gol                                                                                                       |
| 3. Automatizare  | `/aprobari` + `pnpm cron` | webhook idempotent, `interruptOn`, `PostgresSaver`, aprobare după restart, cron cu retry                                                                                               |
| 4. Gateway       | terminal, `litellm/`      | LiteLLM (bază separată `litellm`): chei virtuale, cine a cheltuit, plafonul (422); revocarea și alt provider dacă rămâne timp                                                          |

Toate demo-urile le rulează trainerul. Studenții urmăresc.

## Pregătire (o singură dată)

Postgres în Docker (același Docker îl folosește și LiteLLM, la demo4):

```bash
docker run -d --name pg16 -p 5432:5432 \
  -e POSTGRES_USER=curs -e POSTGRES_PASSWORD=curs -e POSTGRES_DB=curs \
  postgres:16
docker exec pg16 pg_isready      # «accepting connections»; după restartul Mac-ului: docker start pg16
```

Adresa bazei, într-un profil separat, ca să nu suprascrie `DATABASE_URL`-ul altor proiecte din `~/.bash_profile`:

```bash
echo 'export DATABASE_URL=postgresql://curs:curs@localhost:5432/curs' > ~/.llm_lab16
source ~/.llm_lab16              # în FIECARE terminal al lab-ului: dev, cron, reset
```

Apoi:

```bash
pnpm install
pnpm db              # tabelele note, programari, decizii + checkpoint-urile
pnpm verifica        # 63 de verificări offline, cu model fals (partea B golește tabelele)
```

Eroare `password authentication failed for user "..."` cu alt utilizator decât `curs`: terminalul are `DATABASE_URL`-ul altui proiect. `source ~/.llm_lab16` și din nou.

Variabilele vin din profilul din shell (`source ~/.llm_anthropic`), ca din Lab 1. Pe lângă cele obișnuite (`LLM_PROVIDER`, cheia, modelul), Lab 16 folosește:

| Variabilă         | Pentru                                                                          | Implicit                        |
| ----------------- | ------------------------------------------------------------------------------- | ------------------------------- |
| `MODEL_IEFTIN`    | modelul researcher-ului, pe același provider (de ex. `claude-haiku-4-5`)        | modelul principal               |
| `DATABASE_URL`    | Postgres, pentru demo3                                                          | obligatorie la demo3            |
| `CRON_PUBLICARE`  | orarul cron-ului                                                                | `* * * * *` (la fiecare minut)  |
| `CMS_ESECURI`     | de câte ori pică CMS-ul simulat, pe postare                                     | `2`                             |
| `WEBHOOK_SECRET`  | opțional: webhook-ul cere antetul `x-webhook-secret` cu această valoare         | nesetat (fără verificare)       |
| `LLM_MAX_RETRIES` | reîncercările LangChain la provider `openai` (gateway); `0` în `~/.llm_litellm` | nesetat (6, implicit LangChain) |
| `PAUZA_MS`        | doar pentru `pnpm server-fals`: întârzierea fiecărui răspuns                    | `0`                             |

Scripturile (`pnpm db`, `pnpm cron`, `pnpm reset`) citesc doar variabilele exportate în shell. Cine folosește `.env.local`: `set -a; source .env.local; set +a` înainte.

## Rulare

```bash
pnpm dev                                  # paginile /redactie, /code-analyzer, /aprobari
pnpm cron                                 # alt terminal: publicarea (demo3)
CRON_PUBLICARE="*/10 * * * * *" pnpm cron # repetiție: la fiecare 10 secunde
pnpm reset                                # înainte de demo: golește notele, programările, publicat/
pnpm server-fals                          # repetiție fără chei (vezi mai jos)
```

Webhook-ul din demo3, cu curl (pagina `/aprobari` are și un buton care face același lucru):

```bash
curl -X POST localhost:3000/api/nota -H "Content-Type: application/json" \
     -d '{"idNota": 42, "text": "Rapoartele programate: din 3 noiembrie, orice raport din TaskFlow se poate trimite automat."}'
# 202 {"status":"acceptat"}; a doua oară: 200 {"status":"ignorat, duplicat"}
```

### Repetiție fără chei și fără cost

`pnpm server-fals` pornește un server care imită API-ul OpenAI, cu scenariile modelului fals. Apoi:

```bash
export LLM_PROVIDER=openai OPENAI_API_KEY=sk-fals OPENAI_BASE_URL=http://localhost:4010/v1 \
       OPENAI_MODEL=gpt-4.1 MODEL_IEFTIN=gpt-4.1-mini
pnpm dev
```

Toate paginile merg cap-coadă, cu pași, fișiere, aprobare și cost calculat (prețurile gpt-4.1 din `lib/cost.ts`). E același mecanism ca gateway-ul din demo4.

## Structura

```
lib/
  llm.ts                 din Lab 1-15; + opțiunea model (pentru MODEL_IEFTIN)
  cost.ts                din Lab 15, neschimbat
  modele.ts              modelPrincipal, modelIeftin
  surse.ts, fisiere.ts   din Lab 15, neschimbate
  consum.ts              NOU: callback care numără tokenii pe model, și în subagenți
  pasi.ts                NOU: pașii din stream cu subgraphs: true, cu numele agentului
  redactie/
    agent.ts             redacția declarată: subagenți, skills, backend compus, permissions
    prompturi.ts         editor (demo1 / demo3), researcher, writer
  analiza/agent.ts       Code Analyzer: LocalShellBackend pe o copie
  automatizare/
    db.ts                Pool Postgres, tabelele
    note.ts              idempotency la intrare, statusul notelor, audit
    programari.ts        programări idempotente, revendicare
    publica.ts           tool-ul publica (citește fișierele din state)
    redactie-automata.ts redacția + interruptOn + PostgresSaver; ruleazaNota, propunerea, decide
    checkpointer.ts      PostgresSaver
    retry.ts             cuRetry: backoff exponențial, jitter, erori permanente
    cms.ts               CMS simulat: pică de 2 ori, apoi scrie publicat/<cheie>.md
    publicare.ts         cron-ul: revendică, publică cu retry, dead letter
app/
  api/redactie           SSE, demo1
  api/code-analyzer      SSE, demo2
  api/nota               webhook, demo3
  api/aprobari           GET lista, POST decizia
  redactie, code-analyzer, aprobari   paginile
skills/seo/SKILL.md      skill-ul writer-ului (descrierea între ghilimele)
analiza/exemplu/         proiectul analizat în demo2 (cu probleme puse intenționat)
litellm/                 demo4: config.yaml, porneste.sh, chei.sh, profilul ~/.llm_litellm
scripts/                 db, cron, reset
verificare/              test-lab16.ts, model-fals.ts, server-fals.ts
exercitiu/               tema (fact-checker) și rezolvarea
```

## Prin gateway (demo4)

Pașii sunt în `litellm/README.md`. Pe scurt: `bash litellm/porneste.sh`, `bash litellm/chei.sh creeaza`, apoi `source ~/.llm_litellm && pnpm dev`. `lib/llm.ts` rămâne neschimbat: SDK-ul OpenAI citește singur `OPENAI_BASE_URL`.

Două lucruri se schimbă prin gateway, fără nicio eroare:

- **Costul**: aplicația vede aliasul (`redactie-ieftin`), nu modelul real, deci `lib/cost.ts` afișează n/a. Costul real e în gateway (`bash litellm/chei.sh info <cheie>`).
- **Prompt caching**: modelul e `ChatOpenAI`, nu `ChatAnthropic`, deci `createDeepAgent` nu mai adaugă `anthropicPromptCachingMiddleware`. Agenții lungi pe Anthropic merită lăsați pe acces direct.

Cu un singur alias, researcher-ul folosește același model ca editorul. Pentru două modele prin gateway: un al doilea alias în `config.yaml` și `MODEL_IEFTIN=<alias>` în profil.
