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

## Capcane, verificate

| Capcana                                                    | Ce se întâmplă                                                                                                              | Ce faci                                                                                   | Unde e în cod                                                 |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `«: »` în description-ul unui skill, fără ghilimele        | YAML-ul se rupe, skill-ul e sărit; eroare doar în consolă                                                                   | descrierea între ghilimele                                                                | `skills/seo/SKILL.md`                                         |
| ordinea regulilor de permissions                           | prima regulă potrivită decide; `allow /**` pus primul anulează interdicțiile                                                | interdicțiile primele                                                                     | `lib/redactie/agent.ts`                                       |
| subagent fără `tools`                                      | moștenește tools-urile editorului: în demo3, writer-ul ar fi avut `publica` (verificat)                                     | `tools: []` explicit                                                                      | `lib/redactie/agent.ts`                                       |
| permissions pe un subagent                                 | le **înlocuiesc** pe ale editorului, nu se adaugă (citit în codul 1.15.1)                                                   | repetă interdicțiile în regulile subagentului                                             | `lib/redactie/agent.ts`, `exercitiu/referinta.ts`             |
| skill-uri de pe disc fără `deny write /skills/**`          | un agent își poate rescrie skill-ul pentru toate rulările viitoare                                                          | regula de deny (verificat)                                                                | `lib/redactie/agent.ts`                                       |
| `virtualMode` la `LocalShellBackend`                       | limitează tools-urile de fișiere, nu și `execute`: `head ../../package.json` citește proiectul din afara copiei (verificat) | copie, timeout, mediu gol; sandbox real pentru cod necunoscut                             | `lib/analiza/agent.ts`                                        |
| `inheritEnv: false` fără `PATH`                            | shell-ul caută doar în `/usr/bin:/bin`; pe Mac, `npx` nu se găsește                                                         | `env: { PATH }` și nimic altceva                                                          | `lib/analiza/agent.ts`                                        |
| `idNota` din webhook folosit în numele fișierului          | `"../../../.env.local"` ar fi scris în afara `publicat/`                                                                    | validare cu regex la webhook + verificare în CMS (400, testat)                            | `app/api/nota/route.ts`, `lib/automatizare/cms.ts`            |
| idempotency în doi pași (verifică, apoi marchează)         | două livrări simultane trec amândouă                                                                                        | un singur `INSERT ... ON CONFLICT DO NOTHING` (5 livrări simultane: 1 câștigă, verificat) | `lib/automatizare/note.ts`                                    |
| cheia marcată după `agent.invoke`                          | a doua livrare pornește încă un agent                                                                                       | marchează înainte                                                                         | `app/api/nota/route.ts`                                       |
| `noOverlap: true` din node-cron                            | protejează doar în același proces                                                                                           | `UPDATE ... WHERE status = 'programat'` (verificat)                                       | `lib/automatizare/programari.ts`                              |
| `MemorySaver` la aprobări care durează ore                 | un restart pierde aprobarea                                                                                                 | `PostgresSaver` (restart verificat)                                                       | `lib/automatizare/checkpointer.ts`                            |
| dublu-click pe «Aprobă»                                    | agentul s-ar relua de două ori                                                                                              | `preiaPentruDecizie`, același tipar ca revendicarea (409 la a doua)                       | `lib/automatizare/note.ts`                                    |
| `getState` pe un DeepAgent                                 | tipul iese `never`                                                                                                          | cast la `StateSnapshot`                                                                   | `lib/automatizare/redactie-automata.ts`                       |
| `StateBackend` cu `(runtime) => new StateBackend(runtime)` | formă marcată deprecated în 1.15.1                                                                                          | `new StateBackend()`                                                                      | `lib/redactie/agent.ts`                                       |
| mesaje cu același id (server fals)                         | reducer-ul înlocuiește mesajul: răspunsul final dispare                                                                     | id unic pe răspuns                                                                        | `verificare/server-fals.ts`                                   |
| LiteLLM nu poate ajunge la Postgres în Colima              | containerele nu sunt pe aceeași rețea Docker                                                                                | rețeaua `lab16`, Postgres prin DNS-ul `pg16`                                              | `litellm/porneste-complet.sh`                                 |
| pachetul `litellm` din pip, «latest»                       | 1.82.7 și 1.82.8 (24 martie 2026) furau variabilele de mediu                                                                | imaginea Docker oficială, tag fixat                                                       | `litellm/porneste.sh`                                         |
| rută cu stream fără `signal` (22 nov)                      | pagina închisă, agentul face toate cele 14 apeluri (măsurat; cu `signal`: 4)                                                | `signal: request.signal`; NU în webhook și aprobare                                       | `app/api/redactie/route.ts`, `app/api/code-analyzer/route.ts` |
| `split(/\W+/)` pe text cu diacritice (22 nov)              | «Câte săptămâni?» întoarce toate cele 5 surse                                                                               | `normalizeaza` (NFD) + `split(/[^a-z0-9]+/)`                                              | `lib/surse.ts`                                                |
| subiect fără limită de lungime (22 nov)                    | 50.000 de caractere = ~12.500 tokeni la fiecare apel al editorului                                                          | `.max(300)`; sensul rămâne pentru Lab 18                                                  | `lib/redactie/cerere.ts`                                      |
| LiteLLM în aceeași bază cu aplicația (22 nov)              | migrările Prisma pot șterge tabelele necunoscute (documentația LiteLLM)                                                     | bază separată `litellm`                                                                   | `litellm/porneste.sh`                                         |
| 422 «budget_exceeded» de la gateway (22 nov)               | LangChain îl reîncearcă de 6 ori: 7 cereri, ~80 s (măsurat)                                                                 | `LLM_MAX_RETRIES=0` în profil                                                             | `lib/llm.ts`, `litellm/llm_litellm.exemplu`                   |

## Verificat prin rulare

- `pnpm verifica`: 63/63 cu Postgres 16, 41/41 fără `DATABASE_URL` (partea B sărită), model fals (22 nov).
- `tsc --noEmit`, esbuild pe toate fișierele, `next build`.
- Cap-coadă, cu `next start` și serverul fals: `/api/redactie` (pași pe agent, fișiere, `permission denied` pe `/publicat/` și `/skills/`, cost pe două modele), `/api/code-analyzer` (tsc, grep, raport), `/api/nota` (202, apoi duplicat 200, `idNota` cu `../` 400, fără secret 401 când `WEBHOOK_SECRET` e setat), agentul pornit cu `after()`, **restart al serverului**, apoi aprobare cu edit din `/api/aprobari`, a doua decizie 409, `pnpm cron` cu CMS-ul picând de 2 ori și publicând la a 3-a. Screenshot-uri ale celor trei pagini.
- 22 nov, cu `next start` și serverul fals (`PAUZA_MS=700`): subiect de 301 caractere: 400; pagina `/redactie` închisă la secunda 3: 4 cereri la model cu `signal`, 14 fără (rebuild fără `signal`, pentru comparație); `/code-analyzer` închis la secunda 2: 2 cereri, apoi nimic. Un server care imită 422 «budget_exceeded»: 7 cereri și ~80 s cu reîncercările implicite LangChain, 1 cerere cu `LLM_MAX_RETRIES=0`.
- `lib/llm.ts` neschimbat, prin LiteLLM 1.106.6 real (pip, în container, fără bază de date): cererea ajunge la alias, iar răspunsul are `model_name` = aliasul (de aceea `cost.ts` dă n/a). `/key/generate` fără bază: «DB not connected».

## Nu e verificat aici

- Un model real: dacă editorul respectă ordinea, dacă writer-ul aplică skill-ul, tokenii reali, prompt caching.
- Imaginea Docker LiteLLM `v1.106.6` cu baza `litellm`, cheile virtuale, bugetul depășit (textul live al erorii 422), revocarea: nu am putut rula LiteLLM cu bază de date aici. De făcut la repetiție.
- Prompt caching prin gateway: `enable_anthropic_prompt_caching` sau `cache_control_injection_points`.
