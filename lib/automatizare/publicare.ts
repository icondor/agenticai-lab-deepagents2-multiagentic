// lib/automatizare/publicare.ts
//
// ===========================================================================
// CRON-UL: publica la termen, o singura data, cu retry
// ===========================================================================
//
// Ruleaza in procesul lui, separat de Next: `pnpm cron` (scripts/cron.ts).
// Un proces separat inseamna ca serverul web poate fi repornit fara sa
// opreasca publicarea, si invers.
//
// Pentru fiecare programare ajunsa la termen:
//   1. o REVENDICAM (UPDATE conditionat): daca alt proces a luat-o, sarim;
//   2. o trimitem in CMS, cu retry (backoff + jitter);
//   3. status «publicat», sau «esuat» cu motivul (dead letter: il vede omul
//      in pagina /aprobari, nu dispare in tacere).
//
// noOverlap: true (node-cron 4.6.0) nu porneste o rulare noua cat timp cea
// veche inca lucreaza. Protejeaza DOAR in acelasi proces. Intre procese,
// doar revendicarea din baza garanteaza un singur castigator.

import cron from "node-cron";
import { cms } from "./cms";
import { cuRetry } from "./retry";
import { programariLaTermen, revendica, seteazaStatus } from "./programari";

type Jurnal = (mesaj: string) => void;

/** Un tur: tot ce e la termen. Separat de cron ca sa poata fi testat direct. */
export async function publicaCeELaTermen(jurnal: Jurnal = console.log): Promise<number> {
  let publicate = 0;
  for (const p of await programariLaTermen()) {
    if (!(await revendica(p.id))) continue; // altcineva a luat-o deja

    let incercari = 0;
    try {
      const fisier = await cuRetry(
        () => {
          incercari++;
          return cms.publica(p);
        },
        4,
        500,
        (i, e, pauza) => jurnal(`  ${p.cheie}: incercarea ${i} a esuat (${e instanceof Error ? e.message : e}), reincerc peste ${pauza} ms`),
      );
      await seteazaStatus(p.id, "publicat", incercari);
      jurnal(`  ${p.cheie}: publicat dupa ${incercari} incercari, in ${fisier}`);
      publicate++;
    } catch (e) {
      await seteazaStatus(p.id, "esuat", incercari, e instanceof Error ? e.message : String(e));
      jurnal(`  ${p.cheie}: ESUAT dupa ${incercari} incercari (dead letter)`);
    }
  }
  return publicate;
}

// Porneste cron-ul. Expresia implicita: la fiecare minut.
// Pentru teste merge si cu secunde, ca prim camp optional: "*/5 * * * * *".
export function pornestePublicarea(expresie = "* * * * *", jurnal: Jurnal = console.log) {
  if (!cron.validate(expresie)) throw new Error(`Expresie cron invalida: ${expresie}`);
  return cron.schedule(
    expresie,
    async () => {
      jurnal(`[${new Date().toLocaleTimeString("ro-RO")}] verific programarile`);
      await publicaCeELaTermen(jurnal);
    },
    { name: "publicare", noOverlap: true },
  );
}
