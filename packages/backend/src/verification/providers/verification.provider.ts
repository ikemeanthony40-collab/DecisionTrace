
import type {
  OrganisationVerificationProvider,
  OrganisationVerificationRequest,
  OrganisationVerificationResult,
  VerificationProviderName,
} from "../verification.types.js";

export abstract class BaseVerificationProvider
  implements OrganisationVerificationProvider
{
  abstract readonly name: VerificationProviderName;
  abstract readonly supportedCountries: readonly string[];

  supports(request: OrganisationVerificationRequest): boolean {
    return this.supportedCountries.includes(
      request.country.trim().toUpperCase()
    );
  }

  abstract verify(
    request: OrganisationVerificationRequest
  ): Promise<OrganisationVerificationResult>;

  protected createUnavailableResult(
    request: OrganisationVerificationRequest,
    reason: string
  ): OrganisationVerificationResult {
    return {
      status: "UNABLE_TO_VERIFY",
      provider: this.name,
      country: request.country,
      checkedAt: new Date().toISOString(),
      organisationName: request.organisationName,
      ...(request.registrationNumber
        ? { registrationNumber: request.registrationNumber }
        : {}),
      evidenceSummary:
        "The registry provider could not complete the verification request.",
      reason,
    };
  }
}