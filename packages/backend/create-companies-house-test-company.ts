
import dotenv from "dotenv";
import { resolve } from "node:path";

dotenv.config({
  path: resolve(process.cwd(), "../../.env"),
});

dotenv.config({
  path: resolve(process.cwd(), ".env"),
});

const apiKey = process.env.COMPANIES_HOUSE_API_KEY;

if (!apiKey) {
  console.error("Companies House API key is not configured.");
  process.exitCode = 1;
} else {
  const authorization = Buffer.from(`${apiKey}:`).toString("base64");

  try {
    const response = await fetch(
      "https://test-data-sandbox.company-information.service.gov.uk/test-data/company",
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${authorization}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          company_status: "active",
          company_status_detail: "active",
          jurisdiction: "england-wales",
          type: "ltd",
        }),
        signal: AbortSignal.timeout(15000),
      }
    );

    console.log("HTTP status:", response.status);

    if (response.status !== 201) {
      console.error(
        "The sandbox did not create the test company."
      );
      process.exitCode = 1;
    } else {
      const result = (await response.json()) as {
        company_number?: string;
        company_uri?: string;
      };

      if (!result.company_number) {
        console.error(
          "The sandbox response did not contain a company number."
        );
        process.exitCode = 1;
      } else {
        console.log("Test company created successfully.");
        console.log("Company number:", result.company_number);
        console.log("Company profile URI:", result.company_uri ?? "Not supplied");
      }
    }
  } catch {
    console.error(
      "Could not communicate with the Companies House test data generator."
    );
    process.exitCode = 1;
  }
}
