// lib/redactie/cerere.ts
//
// ===========================================================================
// CE ACCEPTA RUTA /api/redactie: validarea intrarii, inainte de agent
// ===========================================================================
//
// Separat de ruta pentru doua motive: Next nu accepta alte exporturi intr-un
// fisier route.ts, iar testul (verificare/test-lab16.ts) verifica schema direct.
//
// .max(300): subiectul ajunge in mesajul catre editor, iar editorul il trimite
// mai departe la researcher si writer. Fara limita, cineva poate lipi in
// formular un text de 50.000 de caractere: ~12.500 de tokeni platiti la FIECARE
// apel de model al editorului, plus ce copiaza subagentii (un articol are
// ~14 apeluri in total). Si fereastra de context se umple degeaba.
// Limita taie cererea la intrare, cu 400, inainte de orice cost.
//
// Ce NU face: nu verifica daca subiectul are sens. «gfhrthgewghtrjh» are 15
// caractere si trece. Asta e un guardrail de continut: Lab 18 (Guardrails)
// porneste de aici, cu un filtru de intrare inaintea agentului.

import { z } from "zod";

export const CerereRedactie = z.object({
  subiect: z.string().min(3).max(300),
  permitePublicat: z.boolean().default(false),
});
