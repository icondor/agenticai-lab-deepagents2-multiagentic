// verificare/server-fals.ts   (pnpm server-fals)
//
// ===========================================================================
// UN SERVER CARE IMITA API-UL OPENAI, PENTRU REPETITIE FARA CHEI SI FARA COST
// ===========================================================================
//
// Raspunde la POST /v1/chat/completions cu scenariile din verificare/model-fals.ts:
// isi alege rolul dupa system prompt si pasul dupa cate raspunsuri de asistent
// are conversatia. Asa poti rula TOATE paginile cap-coada, fara model real:
//
//   terminal 1:  pnpm server-fals
//   terminal 2:  export LLM_PROVIDER=openai OPENAI_API_KEY=sk-fals \
//                       OPENAI_BASE_URL=http://localhost:4010/v1 \
//                       OPENAI_MODEL=gpt-4.1 MODEL_IEFTIN=gpt-4.1-mini
//                pnpm dev
//
// E acelasi mecanism ca la gateway (demo4): ChatOpenAI + OPENAI_BASE_URL.
//
// CAPCANA (Lab 15, regasita aici): fiecare raspuns trebuie sa aiba un id
// unic. ChatOpenAI il foloseste ca id al mesajului, iar reducer-ul de mesaje
// INLOCUIESTE un mesaj cu acelasi id: raspunsul final al editorului disparea.
//
// PAUZA_MS=800 pnpm server-fals: fiecare raspuns vine dupa 800 ms, ca un model
// real. Util ca sa vezi live signal: inchizi pagina /redactie la jumatea
// rularii, iar in terminalul serverului nu mai apar cereri noi.
import http from "node:http";
import { RESEARCHER, WRITER, EDITOR_DEMO1, EDITOR_AUTOMAT, ANALYZER, EDITOR_TEMA, FACT_CHECKER } from "./model-fals";
const SCENARII = [RESEARCHER, WRITER, EDITOR_DEMO1, EDITOR_AUTOMAT, ANALYZER, EDITOR_TEMA, FACT_CHECKER];
const PAUZA_MS = Number(process.env.PAUZA_MS ?? 0);
let n = 0;
http.createServer((req, res) => {
  let corp = "";
  req.on("data", (c) => (corp += c));
  req.on("end", () => {
    const b = JSON.parse(corp || "{}");
    const sistem = (b.messages ?? []).filter((m: { role: string; content: unknown }) => m.role === "system" || m.role === "developer").map((m: { role: string; content: unknown }) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
    const pas = (b.messages ?? []).filter((m: { role: string; content: unknown }) => m.role === "assistant").length;
    const s = SCENARII.find((x) => sistem.includes(x.cand));
    const apeluri = (s?.pasi[pas] ?? []).map((a, i) => ({ id: `call_${++n}_${i}`, type: "function", function: { name: a.name, arguments: JSON.stringify(a.args) } }));
    const prompt = Math.round(corp.length / 4);
    const mesaj = apeluri.length ? { role: "assistant", content: null, tool_calls: apeluri } : { role: "assistant", content: s?.final ?? "necunoscut" };
    console.log(`[mock] ${b.model} ${s?.cand ?? "?"} pas ${pas} -> ${apeluri.map((a) => a.function.name).join(",") || "final"}`);
    const raspunde = () => res.end(JSON.stringify({ id: "chatcmpl-" + (++n), object: "chat.completion", created: 1, model: b.model, choices: [{ index: 0, message: mesaj, finish_reason: apeluri.length ? "tool_calls" : "stop" }], usage: { prompt_tokens: prompt, completion_tokens: 20, total_tokens: prompt + 20 } }));
    res.writeHead(200, { "Content-Type": "application/json" });
    setTimeout(raspunde, PAUZA_MS);
  });
}).listen(4010, () => console.log("Server fals OpenAI pe http://localhost:4010/v1"));
