// app/page.tsx
//
// Pagina de start trimite la primul demo. Demo 4 (LiteLLM) nu are pagina:
// se face din terminal, cu profilul ~/.llm_litellm (vezi litellm/README.md).

import { redirect } from "next/navigation";

export default function Home() {
  redirect("/redactie");
}
