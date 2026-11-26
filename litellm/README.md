# Demo 4: gateway-ul LiteLLM

Opțional. Fără el, aplicația merge exact ca până acum, direct la provider, cu profilele `~/.llm_*`.

## Pași

```bash
# 0. Colima pornit; LiteLLM foloseste o retea comuna cu Postgres.
#    Scriptul complet porneste Colima/Postgres, creeaza baza «litellm»,
#    pastreaza cheile si genereaza profilurile de aplicatie la prima rulare.
colima start
docker context use colima
source ~/.llm_lab16
source ~/.llm_gemini                        # GOOGLE_API_KEY, pentru pasul 5

# 1. Gateway-ul
bash litellm/porneste-complet.sh
docker logs -f litellm                      # asteapta «Uvicorn running on http://0.0.0.0:4000»

# 2. Profilurile sunt create automat; porneste aplicatia
source ~/.llm_lab16 && source ~/.llm_litellm && pnpm dev

# 4. Cine a cheltuit, plafonul, revocarea
bash litellm/chei.sh info sk-...            # cheltuiala pe cheie
# rulezi /code-analyzer cu cheia de 0,05 $ pana e refuzata; citesti eroarea
bash litellm/chei.sh sterge sk-...          # revoci code-analyzer; redactia merge mai departe

# 5. Alt provider: in config.yaml, aliasul redactie-ieftin pe Gemini
docker restart litellm                      # aplicatia nu se schimba

# Inapoi la accesul direct
source ~/.llm_anthropic && pnpm dev
```

Interfața web a gateway-ului: http://localhost:4000/ui (cu master key).

## De ce o bază separată

LiteLLM își gestionează singur schema cu Prisma. Documentația lor (nov 2026) spune că, la un rollback de imagine, migrarea șterge tabelele și coloanele pe care imaginea nu le cunoaște. Într-o bază comună cu aplicația, asta ar însemna `note`, `programari`, `decizii` și checkpoint-urile. Același server Postgres, altă bază: `litellm`.

## De verificat la repetiție

- Tag-ul imaginii: `v1.106.6` în `porneste.sh` (stabilă, 28 oct 2026; aceeași versiune cu care s-a verificat `lib/llm.ts` prin gateway, din pip). Linia LTS e `1.108.x`.
- Că `porneste.sh` creează baza `litellm` (`docker exec pg16 createdb -U curs litellm`); dacă containerul sau userul tău au alt nume, creeaz-o manual.
- Eroarea la buget depășit (pasul 4). Documentația LiteLLM: HTTP 422, `"type": "budget_exceeded"`, mesaj «Budget has been exceeded! Key=... Current cost: ..., Max budget: ...». Confirmă textul live.
- LiteLLM si `pg16` sunt atasate la reteaua Docker `lab16`; gateway-ul foloseste DNS-ul `pg16`.
- Prompt caching prin gateway: `enable_anthropic_prompt_caching: true` în `litellm_settings` (comentat în `config.yaml`) sau `cache_control_injection_points` pe model. Rulați același demo de două ori în 5 minute și căutați tokeni citiți din cache.
