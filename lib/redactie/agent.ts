// lib/redactie/agent.ts
//
// ===========================================================================
// REDACTIA, DECLARATA: un editor-sef si doi subagenti (demo1 si demo3)
// ===========================================================================
//
// In Lab 14 am scris echipa de mana: un createAgent pentru fiecare membru si
// cate un tool() care il cheama. Aici e o singura declaratie:
//
//   subagents: [researcher, writer]   obiecte cu name, description, systemPrompt
//   tool-ul task                      vine gata facut, unul pentru toti
//   fisiere comune                    researcher-ul scrie /cercetare/note.md,
//                                     writer-ul il citeste direct
//
// Piesele noi fata de Lab 15:
//   - model pe subagent: researcher-ul merge pe modelul ieftin (lib/modele.ts)
//   - skills pe subagent: doar writer-ul vede skill-ul seo
//   - permissions: nimeni nu scrie in /publicat/ si nimeni nu modifica skill-urile
//
// Aceeasi functie serveste ambele demo-uri; difera promptul editorului si,
// in demo3, tool-ul publica + aprobarea (lib/automatizare/redactie-automata.ts).

import path from "node:path";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import type { StructuredToolInterface } from "@langchain/core/tools";
import {
  createDeepAgent,
  CompositeBackend,
  StateBackend,
  FilesystemBackend,
  type SubAgent,
  type FilesystemPermission,
} from "deepagents";
import type { InterruptOnConfig } from "langchain";
import { cautaSurse } from "../surse";
import { PROMPT_RESEARCHER, PROMPT_WRITER } from "./prompturi";

/** Folderul de pe disc cu skill-urile: skills/seo/SKILL.md. */
export const FOLDER_SKILLS = path.join(process.cwd(), "skills");

// ---------------------------------------------------------------------------
// PERMISSIONS: prima regula care se potriveste decide (first match wins).
// Fara nicio regula potrivita, accesul e permis.
//
// CAPCANA (verificata): ordinea conteaza. Daca regula «allow /**» ar fi
// prima, interdictiile de dupa ea nu s-ar aplica niciodata.
//
// De ce si /skills/**: skill-urile vin de pe disc (FilesystemBackend, mai
// jos). Fara regula, un agent ar putea rescrie skills/seo/SKILL.md, adica
// propriile instructiuni, pentru toate rularile viitoare.
//
// Regulile de aici se aplica editorului SI subagentilor care nu au campul
// lor permissions. CAPCANA (citita in codul bibliotecii, 1.15.1): un subagent
// cu propriul permissions NU le mosteneste pe acestea; ale lui le INLOCUIESC
// (input.permissions ?? permissions). Daca dati writer-ului reguli proprii,
// repetati in ele si interdictiile pentru /publicat/ si /skills/.
// ---------------------------------------------------------------------------
export const PERMISIUNI: FilesystemPermission[] = [
  { operations: ["write"], paths: ["/publicat/**", "/skills/**"], mode: "deny" },
  { operations: ["read", "write"], paths: ["/**"], mode: "allow" },
];

/**
 * Pentru contrast, in demo1 (bifa din pagina /redactie): aceleasi reguli, FARA
 * interdictia pe /publicat/. Atunci promptul castiga: editorul scrie
 * /publicat/articol.md. Interdictia pe /skills/ ramane.
 * Atentie: in demo1, /publicat/ e doar un fisier virtual in state. Publicarea
 * reala (demo3) trece prin tool-ul publica si aprobare, cu PERMISIUNI.
 */
export const PERMISIUNI_FARA_PUBLICAT: FilesystemPermission[] = [
  { operations: ["write"], paths: ["/skills/**"], mode: "deny" },
  { operations: ["read", "write"], paths: ["/**"], mode: "allow" },
];

/**
 * Cei doi subagenti. Editorul vede DOAR name si description: din ele decide
 * pe cine cheama si ce ii cere. Descrierea e o fisa de post: ce face, unde
 * lasa rezultatul.
 *
 * Al treilea, general-purpose, il adauga biblioteca singura. El primeste
 * tools-urile editorului (in demo3, si publica) si interruptOn-ul editorului
 * (citit in codul 1.15.1), deci nici prin el nu se publica fara aprobare.
 */
export function subagentiRedactie(modelIeftin: BaseChatModel): SubAgent[] {
  return [
    {
      name: "researcher",
      description: "Cauta fapte in surse si le salveaza in /cercetare/note.md, fiecare cu id-ul sursei.",
      systemPrompt: PROMPT_RESEARCHER,
      tools: [cautaSurse],
      model: modelIeftin, // cercetarea nu cere modelul mare; face cele mai multe apeluri
    },
    {
      name: "writer",
      description: "Scrie /articole/articol.md si /articole/linkedin.md din /cercetare/note.md.",
      systemPrompt: PROMPT_WRITER,
      // CAPCANA (verificata): un subagent FARA `tools` primeste tools-urile
      // editorului. In demo3 asta ar insemna ca writer-ul are publica. Lista
      // goala = doar tools-urile de fisiere, care vin oricum din middleware.
      tools: [],
      skills: ["/skills/"], // doar writer-ul vede skill-ul seo; editorul nu
      // Fara `model`: writer-ul primeste modelul editorului (principal).
    },
  ];
}

export type OptiuniRedactie = {
  model: BaseChatModel;
  modelIeftin: BaseChatModel;
  systemPrompt: string;
  /** Tools-urile editorului. demo1: niciunul. demo3: publica. */
  tools?: StructuredToolInterface[];
  /** Implicit researcher + writer. Tema: plus fact-checker (exercitiu/referinta.ts). */
  subagenti?: SubAgent[];
  /** Implicit PERMISIUNI. Bifa din demo1: PERMISIUNI_FARA_PUBLICAT. */
  permisiuni?: FilesystemPermission[];
  checkpointer?: BaseCheckpointSaver;
  interruptOn?: Record<string, boolean | InterruptOnConfig>;
};

export function creeazaRedactia(o: OptiuniRedactie) {
  return createDeepAgent({
    model: o.model,
    systemPrompt: o.systemPrompt,
    // Editorul NU are cautaSurse: ca sa afle fapte, trebuie sa delege.
    tools: o.tools ?? [],
    subagents: o.subagenti ?? subagentiRedactie(o.modelIeftin),

    // BACKEND: doua locuri, o singura vedere pentru agent.
    //   "/skills/..."  de pe disc, din folderul skills/ (virtualMode: nu iese din el)
    //   orice altceva  in state (StateBackend), comun editorului si subagentilor
    // In 1.15.1 StateBackend se creeaza fara argumente; forma veche,
    // (runtime) => new StateBackend(runtime), e marcata deprecated.
    backend: new CompositeBackend(new StateBackend(), {
      "/skills/": new FilesystemBackend({ rootDir: FOLDER_SKILLS, virtualMode: true }),
    }),

    permissions: o.permisiuni ?? PERMISIUNI,
    checkpointer: o.checkpointer,
    interruptOn: o.interruptOn,
  });
}
