import { build } from "vite";

const [script, ...args] = process.argv.slice(2);
const commands = ["simulate-season", "benchmark-season", "verify-save", "check-regressions", "measure-replays"];

try {
  if (!commands.includes(script)) throw new Error(`Unknown simulation script: ${script ?? "(none)"}.`);

  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: "error",
    ssr: { noExternal: ["fifa-name-generator"] },
    build: {
      ssr: `scripts/${script}.ts`,
      write: false,
      rollupOptions: {
        output: { inlineDynamicImports: true, paths: id => import.meta.resolve(id) }
      }
    }
  });
  const entry = result.output.find(item => item.type === "chunk" && item.isEntry);
  if (!entry) throw new Error(`Could not build ${script}.`);
  const { main } = await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString("base64")}`);
  await main(args);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
