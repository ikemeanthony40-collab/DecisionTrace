import { pool } from "../db/postgres.js";
import { runSimulationWorkerPass } from "./simulation.worker.js";

async function main(): Promise<void> {
  const workerId = process.env.SIMULATION_WORKER_ID?.trim();
  const leaseSecondsText = process.env.SIMULATION_LEASE_SECONDS?.trim();

  if (!workerId) {
    throw new Error("SIMULATION_WORKER_ID must be explicitly configured.");
  }

  if (!leaseSecondsText || !/^[1-9]\d*$/.test(leaseSecondsText)) {
    throw new Error(
      "SIMULATION_LEASE_SECONDS must be explicitly configured as a positive integer.",
    );
  }

  const leaseSeconds = Number(leaseSecondsText);

  if (!Number.isSafeInteger(leaseSeconds)) {
    throw new Error("SIMULATION_LEASE_SECONDS exceeds the safe integer range.");
  }

  try {
    const result = await runSimulationWorkerPass(workerId, leaseSeconds);
    console.log("Simulation worker pass result:");
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("Simulation worker pass failed:", error);
  process.exitCode = 1;
});