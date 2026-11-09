
import dotenv from "dotenv";
import { resolve } from "node:path";

dotenv.config({
  path: resolve(process.cwd(), "../../.env"),
});

dotenv.config({
  path: resolve(process.cwd(), ".env"),
});

const apiKey = process.env.COMPANIES_HOUSE_API_KEY;
const baseUrl = process.env.COMPANIES_HOUSE_API_BASE_URL;

if (!apiKey || !baseUrl) {
  console.error("Companies House configuration is incomplete.");
  process.exitCode = 1;
} else {
  const authorization = Buffer.from(`${apiKey}:`).toString("base64");

  try {
    const response = await fetch(
      `${baseUrl.replace(/\/+$/, "")}/company/95573596`,
      {
        method: "GET",
        headers: {
          Authorization: `Basic ${authorization}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10000),
      }
    );

    console.log("HTTP status:", response.status);

    if (!response.ok) {
      console.error("Company profile lookup failed.");
      process.exitCode = 1;
    } else {
      const profile = (await response.json()) as {
        company_name?: string;
        company_number?: string;
        company_status?: string;
        type?: string;
      };

      console.log("Companies House sandbox connection succeeded.");
      console.log("Registered name:", profile.company_name);
      console.log("Company number:", profile.company_number);
      console.log("Company status:", profile.company_status);
      console.log("Legal form:", profile.type);
    }
  } catch {
    console.error("Companies House sandbox request failed.");
    process.exitCode = 1;
  }
}
