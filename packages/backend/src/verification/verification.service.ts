
import type {
  OrganisationVerificationProvider,
  OrganisationVerificationRequest,
  OrganisationVerificationResult,
} from "./verification.types.js";

const providers: OrganisationVerificationProvider[] = [];

export function registerVerificationProvider(
  provider: OrganisationVerificationProvider
): void {
  const alreadyRegistered = providers.some(
    (existing) => existing.name === provider.name
  );

  if (alreadyRegistered) {
    throw new Error(
      `Verification provider ${provider.name} is already registered.`
    );
  }

  providers.push(provider);
}

export function getAvailableVerificationProviders(): string[] {
  return providers.map((provider) => provider.name);
}

export async function verifyOrganisation(
  request: OrganisationVerificationRequest
): Promise<OrganisationVerificationResult> {
  const country = request.country.trim().toUpperCase();
  const organisationName = request.organisationName.trim();
  const registrationNumber = request.registrationNumber?.trim();

  if (!country || !organisationName) {
    throw new Error(
      "Country and organisation name are required for verification."
    );
  }

  if (country.length !== 2) {
    throw new Error(
      "Country must be supplied as a two-letter ISO country code."
    );
  }

  const normalizedRequest: OrganisationVerificationRequest = {
    ...request,
    country,
    organisationName,
    ...(registrationNumber ? { registrationNumber } : {}),
  };

  const provider = providers.find((candidate) =>
  candidate.supports(normalizedRequest)
);

  if (!provider) {
    return {
      status: "MANUAL_REVIEW_REQUIRED",
      provider: "OTHER",
      country,
      checkedAt: new Date().toISOString(),
      organisationName,
      ...(registrationNumber ? { registrationNumber } : {}),
      evidenceSummary:
        "No automated organisation registry provider is configured for this country.",
      reason:
        "The application requires manual organisation verification.",
    };
  }

  return provider.verify(normalizedRequest);
}
