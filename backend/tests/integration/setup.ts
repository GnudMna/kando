import { inject } from "vitest";

// src/db.ts は import 時に DATABASE_URL を読むため、テストファイルの import より前に差し替える
process.env.DATABASE_URL = inject("databaseUrl");
