// Lancer : node --experimental-strip-types src/lib/bottleneck.test.ts
// @ts-ignore -- Node exige l'extension .ts ; tsc (moduleResolution bundler) la refuse sans allowImportingTsExtensions.
import { estimateBottleneck, healthScore, scoreCpu, scoreGpu } from "./bottleneck.ts";

let failed = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` -> ${JSON.stringify(detail)}`}`);
}

// Noms tels que Windows les renvoie.
const cpu3700 = scoreCpu("AMD Ryzen 7 3700X 8-Core Processor");
const gpu5600 = scoreGpu("AMD Radeon RX 5600 XT");
check("Ryzen 7 3700X reconnu", cpu3700 === 60, cpu3700);
check("RX 5600 XT reconnue", gpu5600 === 30, gpu5600);

const pc = estimateBottleneck(cpu3700!, gpu5600!);
check("3700X + 5600 XT : légèrement GPU-limité", pc.verdict === "gpu" && pc.percent >= 8 && pc.percent < 20, pc);

check("X3D > X", scoreCpu("AMD Ryzen 7 7800X3D 8-Core Processor")! > scoreCpu("AMD Ryzen 7 7700X 8-Core Processor")!);
check("Ryzen 9000 > Ryzen 1000", scoreCpu("AMD Ryzen 5 9600X")! > scoreCpu("AMD Ryzen 5 1600")!);
check("Intel 6e gen", scoreCpu("Intel(R) Core(TM) i5-6600K CPU @ 3.50GHz") === 41);
check("Intel 14e gen", scoreCpu("Intel(R) Core(TM) i9-14900K") === 98);
check("Intel portable 11e gen", scoreCpu("11th Gen Intel(R) Core(TM) i7-1165G7 @ 2.80GHz") === 53);
check("Core Ultra 7 265K", scoreCpu("Intel(R) Core(TM) Ultra 7 265K") === 90);
check("CPU inconnu", scoreCpu("Qualcomm Snapdragon X Elite") === null);

check("4070 Ti Super ≠ 4070", scoreGpu("NVIDIA GeForce RTX 4070 Ti SUPER") === 75);
check("RTX 4070", scoreGpu("NVIDIA GeForce RTX 4070") === 57);
check("GTX 970", scoreGpu("NVIDIA GeForce GTX 970") === 16);
check("RX 7900 XTX ≠ XT", scoreGpu("AMD Radeon RX 7900 XTX") === 88);
check("RX 480", scoreGpu("Radeon (TM) RX 480 Graphics") === 19);
check("Arc B580", scoreGpu("Intel(R) Arc(TM) B580 Graphics") === 43);
check("RTX 50", scoreGpu("NVIDIA GeForce RTX 5070 Ti") === 82);
check("RX 9070 XT", scoreGpu("AMD Radeon RX 9070 XT") === 83);
check("GPU portable réduit", scoreGpu("NVIDIA GeForce RTX 4060 Laptop GPU")! < 38);
check("iGPU faible", scoreGpu("Intel(R) UHD Graphics 630") === 5);

check("vieux CPU + RTX 4090 : CPU-limité", estimateBottleneck(scoreCpu("Intel Core i5-6600K")!, 100).verdict === "cpu");
check("7800X3D + 4090 : équilibré", estimateBottleneck(100, 100).verdict === "balanced");

const healthy = healthScore({ ramUsedBytes: 8, ramTotalBytes: 32, disks: [{ mount: "C:", totalBytes: 100, freeBytes: 50 }], temperatures: [] });
check("PC sain = 100", healthy.score === 100 && healthy.issues.length === 0, healthy);
const sick = healthScore({
  ramUsedBytes: 31,
  ramTotalBytes: 32,
  disks: [{ mount: "C:", totalBytes: 100, freeBytes: 3 }],
  temperatures: [["CPU", 95]],
});
check("PC en souffrance", sick.score === 30 && sick.issues.length === 3, sick);

if (failed) throw new Error(`${failed} test(s) en échec`);
console.log("Tous les tests passent.");
