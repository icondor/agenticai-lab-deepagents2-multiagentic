// app/api/redactie/route.ts
//
// ===========================================================================
// DEMO 1: redactia (editor + researcher + writer), live in pagina
// ===========================================================================
//
//   POST { subiect, permitePublicat }   raspuns SSE (lib/sse.ts)
//
// permitePublicat (bifa din pagina): scoate interdictia pe /publicat/, ca sa
// se vada contrastul: fara regula, promptul castiga si fisierul se scrie.
//
// Diferenta fata de Lab 15: stream cu subgraphs: true, ca sa vedem si pasii
// din subagenti (lib/pasi.ts), si un callback care numara tokenii pe model,
// inclusiv in subagenti (lib/consum.ts).
//
// Trei protectii, aceleasi ca in Lab 15 dupa review (slide-urile 16 si 17):
//   1. CerereRedactie (lib/redactie/cerere.ts): subiect intre 3 si 300 de caractere
//   2. signal: request.signal: agentul se opreste cand pagina se inchide
//   3. recursionLimit: 100: un agent care se invarte in cerc se opreste

import { NextRequest } from "next/server";
import { creeazaRedactia, PERMISIUNI, PERMISIUNI_FARA_PUBLICAT } from "@/lib/redactie/agent";
import { PROMPT_EDITOR_DEMO1 } from "@/lib/redactie/prompturi";
import { modelPrincipal, modelIeftin } from "@/lib/modele";
import { ColectorConsum } from "@/lib/consum";
import { CititorPasi } from "@/lib/pasi";
import { fisiereDinState } from "@/lib/fisiere";
import { raspunsSse } from "@/lib/sse";
import { CerereRedactie } from "@/lib/redactie/cerere";
import type { Eveniment } from "@/lib/evenimente";

export const runtime = "nodejs";

type Stare = { messages?: { text: string }[]; files?: Record<string, { content: string | string[] }> };

export async function POST(request: NextRequest) {
  const corp = CerereRedactie.safeParse(await request.json().catch(() => null));
  if (!corp.success) return Response.json({ error: "Cerere invalida" }, { status: 400 });

  return raspunsSse<Eveniment>(async (emite) => {
    const agent = creeazaRedactia({
      model: modelPrincipal(),
      modelIeftin: modelIeftin(),
      systemPrompt: PROMPT_EDITOR_DEMO1,
      permisiuni: corp.data.permitePublicat ? PERMISIUNI_FARA_PUBLICAT : PERMISIUNI,
    });
    const colector = new ColectorConsum();
    const cititor = new CititorPasi("editor");
    let ultimaStare: Stare = {};
    let fisiereAnterioare = "";

    // CAPCANA (cost, verificata in Lab 15 si aici): agentul NU se opreste cand
    // pagina se inchide. LangGraph ruleaza graful mai departe chiar daca nu mai
    // citeste nimeni stream-ul: editorul, researcher-ul si writer-ul platesc
    // pana la capat un articol pe care nu-l mai vede nimeni.
    //   signal          Next 16 il anuleaza cand clientul inchide conexiunea;
    //                   LangGraph se opreste la urmatorul pas, si in subagenti
    //   recursionLimit  createDeepAgent pune 10.000; cel din apel il inlocuieste.
    //                   Pasi de graf, nu apeluri de model: 100 lasa loc unui articol.
    const evenimente = (await agent.stream(
      { messages: [{ role: "user", content: `Scrie articolul de blog si postarea LinkedIn. Subiect: ${corp.data.subiect}` }] },
      { streamMode: ["updates", "values"], subgraphs: true, callbacks: [colector], signal: request.signal, recursionLimit: 100 },
    )) as AsyncIterable<[string[], string, unknown]>;

    for await (const [namespace, mode, chunk] of evenimente) {
      if (mode === "updates") {
        for (const pas of cititor.pasi(namespace, chunk as Parameters<CititorPasi["pasi"]>[1])) emite({ tip: "pas", pas });
        continue;
      }
      // "values" vin si din subagenti; fisierele comune le citim din state-ul editorului.
      if (namespace.length > 0) continue;
      ultimaStare = chunk as Stare;
      const fisiere = fisiereDinState(ultimaStare.files);
      const cheie = JSON.stringify(fisiere);
      if (cheie !== fisiereAnterioare) {
        fisiereAnterioare = cheie;
        emite({ tip: "fisiere", fisiere });
      }
    }

    emite({ tip: "gata", raspuns: ultimaStare.messages?.at(-1)?.text ?? "", consum: colector.rezultat() });
  });
}
