
import { BaseVerificationProvider } from "./verification.provider.js";
import type {
  OrganisationVerificationRequest,
  OrganisationVerificationResult,
} from "../verification.types.js";

export class NigeriaCACProvider extends BaseVerificationProvider {
  readonly name = "NIGERIA_CAC" as const;
  readonly supportedCountries = ["NG"] as const;
  supports(request: OrganisationVerificationRequest): boolean {
    return request.country.trim().toUpperCase() === "NG";
  }

  async verify(
    request: OrganisationVerificationRequest
  ): Promise<OrganisationVerificationResult> {
    if (request.country.toUpperCase() !== "NG") {
      throw new Error(
        "The Nigeria CAC provider only supports Nigerian organisations."
      );
    }

    if (!request.registrationNumber?.trim()) {
      return {
        status: "MANUAL_REVIEW_REQUIRED",
        provider: this.name,
        country: "NG",
        checkedAt: new Date().toISOString(),
        organisationName: request.organisationName,
        evidenceSummary:
          "A CAC registration number was not supplied. Independent registry verification has not been performed.",
        reason:
          "A registration number is required before CAC verification can be attempted.",
      };
    }

    return this.createUnavailableResult(
      request,
      "The CAC provider adapter is not connected to an authorized live registry service. No independent registry lookup has been performed."
    );
  }
}
