// Кроссплатформенный `... | tee <log>`: запускает команду и дублирует
// stdout/stderr в файл и в консоль. Используется скриптом dev.
//
//   node scripts/run-with-tee.mjs dev.log -- next dev -p 3000
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const separator = argv.indexOf("--");

if (separator < 1 || separator === argv.length - 1) {
  console.error("Использование: run-with-tee.mjs <log-файл> -- <команда> [аргументы]");
  process.exit(1);
}

const logName = argv[0];
const [command, ...args] = argv.slice(separator + 1);

/** next — JS-скрипт из node_modules: запускаем его текущим рантаймом. */
function resolveCommand(name, rest) {
  if (name === "next") {
    return {
      file: process.execPath,
      args: [path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next"), ...rest],
    };
  }
  if (name === "node" || name === "bun") {
    return { file: process.execPath, args: rest };
  }
  return { file: name, args: rest };
}

const resolved = resolveCommand(command, args);
const log = createWriteStream(path.resolve(process.cwd(), logName), { flags: "a" });

const child = spawn(resolved.file, resolved.args, { stdio: ["inherit", "pipe", "pipe"] });

for (const stream of [child.stdout, child.stderr]) {
  stream.on("data", (chunk) => {
    log.write(chunk);
    process.stdout.write(chunk);
  });
}

child.on("exit", (code, signal) => {
  log.end();
  process.exitCode = code ?? (signal ? 1 : 0);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
