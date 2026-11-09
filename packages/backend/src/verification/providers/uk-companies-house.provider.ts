
import { BaseVerificationProvider } from "./verification.provider.js";
import type {
  OrganisationVerificationRequest,
  OrganisationVerificationResult,
  OrganisationRegistryRecord,
} from "../verification.types.js";

interface CompaniesHouseProfile {
  company_name?: string;
  company_number?: string;
  type?: string;
  company_status?: string;
  date_of_creation?: string;
  registered_office_address?: {
    address_line_1?: string;
    address_line_2?: string;
    locality?: string;
    region?: string;
    postal_code?: string;
    country?: string;
  };
}

export class UKCompaniesHouseProvider extends BaseVerificationProvider {
  readonly name = "UK_COMPANIES_HOUSE";
  readonly supportedCountries = ["GB"] as const;

  supports(request: OrganisationVerificationRequest): boolean {
    return request.country.trim().toUpperCase() === "GB";
  }

  
  async verify(
    request: OrganisationVerificationRequest
  ): Promise<OrganisationVerificationResult> {
    const registrationNumber = request.registrationNumber?.trim();

    if (!registrationNumber) {
      return {
        status: "MANUAL_REVIEW_REQUIRED",
        provider: this.name,
        country: "GB",
        checkedAt: new Date().toISOString(),
        organisationName: request.organisationName,
        evidenceSummary:
          "A Companies House registration number was not supplied. Independent registry verification has not been performed.",
        reason:
          "A registration number is required before Companies House verification can be attempted.",
      };
    }

    const apiKey = process.env.COMPANIES_HOUSE_API_KEY;
    const baseUrl = process.env.COMPANIES_HOUSE_API_BASE_URL;

    if (!apiKey || !baseUrl) {
      return this.createUnavailableResult(
        request,
        "Companies House API configuration is incomplete. Check the backend environment variables."
      );
    }

    const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");
    const endpoint =
      `${normalizedBaseUrl}/company/${encodeURIComponent(registrationNumber)}`;

    const authorization = Buffer.from(`${apiKey}:`).toString("base64");

    try {
      const response = await fetch(endpoint, {
        method: "GET",
        headers: {
          Authorization: `Basic ${authorization}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10000),
      });

      if (response.status === 404) {
        return this.createUnavailableResult(
          request,
          "Companies House did not return a company profile for the supplied registration number."
        );
      }

      if (!response.ok) {
        return this.createUnavailableResult(
          request,
          `Companies House API returned HTTP ${response.status}. Verification could not be completed.`
        );
      }

      const profile =
        (await response.json()) as CompaniesHouseProfile;

      if (
        !profile.company_name ||
        !profile.company_number ||
        !profile.company_status
      ) {
        return this.createUnavailableResult(
          request,
          "The Companies House response did not contain all the company details required for verification."
        );
      }

      const returnedRegistrationNumber =
        profile.company_number.trim().toUpperCase();

      const suppliedRegistrationNumber =
        registrationNumber.trim().toUpperCase();

      if (
        returnedRegistrationNumber !== suppliedRegistrationNumber
      ) {
        return {
          status: "MISMATCH_DETECTED",
          provider: this.name,
          country: "GB",
          checkedAt: new Date().toISOString(),
          organisationName: request.organisationName,
          registrationNumber,
          evidenceSummary:
            "The registration number returned by Companies House does not match the number supplied by the applicant.",
          reason:
            "The applicant-supplied registration number and the registry-returned registration number differ.",
        };
      }

      const registeredName = profile.company_name.trim();
      const suppliedName = request.organisationName.trim();

      const normalizeName = (name: string): string =>
        name
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "");

      const nameMatches =
        normalizeName(registeredName) === normalizeName(suppliedName);

      const address = profile.registered_office_address;

      const registeredAddress = address
        ? [
            address.address_line_1,
            address.address_line_2,
            address.locality,
            address.region,
            address.postal_code,
            address.country,
          ]
            .filter(Boolean)
            .join(", ")
        : undefined;

      const matchedRecord: OrganisationRegistryRecord = {
        organisationName: registeredName,
        registrationNumber: profile.company_number,
        country: "GB",
        ...(profile.type ? { legalForm: profile.type } : {}),
        registrationStatus: profile.company_status,
        ...(registeredAddress ? { registeredAddress } : {}),
        ...(profile.date_of_creation
          ? { dateOfRegistration: profile.date_of_creation }
          : {}),
      };

      if (!nameMatches) {
        return {
          status: "MISMATCH_DETECTED",
          provider: this.name,
          country: "GB",
          checkedAt: new Date().toISOString(),
          organisationName: suppliedName,
          registrationNumber,
          matchedRecord,
          evidenceSummary:
            "A Companies House company profile was found, but its registered name does not match the applicant's supplied organisation name.",
          reason:
            `Applicant supplied "${suppliedName}", while Companies House returned "${registeredName}".`,
        };
      }

      if (profile.company_status.toLowerCase() !== "active") {
        return {
          status: "UNVERIFIED",
          provider: this.name,
          country: "GB",
          checkedAt: new Date().toISOString(),
          organisationName: suppliedName,
          registrationNumber,
          matchedRecord,
          evidenceSummary:
            "The company name and registration number matched a Companies House record, but the company is not currently recorded as active.",
          reason:
            `Companies House reports the company status as "${profile.company_status}".`,
        };
      }

      return {
        status: "VERIFIED",
        provider: this.name,
        country: "GB",
        checkedAt: new Date().toISOString(),
        organisationName: suppliedName,
        registrationNumber,
        matchedRecord,
        evidenceSummary:
          "The supplied organisation name and registration number matched an active company profile retrieved from Companies House.",
      };
    } catch (error) {
      const reason =
        error instanceof Error && error.name === "TimeoutError"
          ? "The Companies House API request timed out."
          : "The Companies House API could not be reached or returned an unreadable response.";

     return this.createUnavailableResult(request, reason);
    }
  }
}

