
import dotenv from "dotenv";
import { resolve } from "node:path";
import { UKCompaniesHouseProvider } from "./src/verification/providers/uk-companies-house.provider.js";

dotenv.config({
  path: resolve(process.cwd(), "../../.env"),
});

dotenv.config({
  path: resolve(process.cwd(), ".env"),
});

const provider = new UKCompaniesHouseProvider();

const result = await provider.verify({
  country: "GB",
  organisationName: "COMPANY 95573596 LIMITED",
  registrationNumber: "95573596",
  legalForm: "ltd",
});

console.log("Provider:", result.provider);
console.log("Verification status:", result.status);
console.log("Organisation:", result.organisationName);
console.log("Registration number:", result.registrationNumber);
console.log("Evidence:", result.evidenceSummary);

if (result.matchedRecord) {
  console.log("Registered name:", result.matchedRecord.organisationName);
  console.log("Registered status:", result.matchedRecord.registrationStatus);
  console.log("Registered legal form:", result.matchedRecord.legalForm);
}

if (result.reason) {
  console.log("Reason:", result.reason);
}
