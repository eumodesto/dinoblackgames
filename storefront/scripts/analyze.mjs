// Relatório de tamanho do JavaScript (fase 5 do plano de performance).
// Uso: npm run analyze  ->  abre os relatórios em .next-analyze/analyze/client.html (e nodejs.html, edge.html).
// Roda numa pasta de build própria para não pisar na .next do servidor de desenvolvimento, e devolve o
// tsconfig.json como estava (o Next reescreve o "include" quando a pasta de build muda).
// Rode antes de adicionar uma biblioteca nova e compare o client.html de antes e de depois.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const tsconfig = readFileSync("tsconfig.json", "utf8");
const result = spawnSync("npx", ["next", "build"], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, ANALYZE: "true", NEXT_DIST_DIR: ".next-analyze" },
});
writeFileSync("tsconfig.json", tsconfig);
if (result.status === 0) console.log("\nRelatórios em .next-analyze/analyze/ (client.html é o que o navegador baixa).");
process.exit(result.status ?? 1);
