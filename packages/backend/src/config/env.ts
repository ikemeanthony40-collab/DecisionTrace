
import dotenv from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const currentDirectory = dirname(fileURLToPath(import.meta.url));

// Project root: Kiroween2026/.env
const projectRootEnv = resolve(
  currentDirectory,
  "../../../../.env"
);

// Backend: packages/backend/.env
const backendEnv = resolve(
  currentDirectory,
  "../../.env"
);

// Load project-root variables first.
dotenv.config({
  path: projectRootEnv,
});

// Load backend variables without overriding existing values.
dotenv.config({
  path: backendEnv,
});
