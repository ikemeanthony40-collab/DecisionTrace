
export type VerificationStatus =
  | "VERIFIED"
  | "UNVERIFIED"
  | "MISMATCH_DETECTED"
  | "UNABLE_TO_VERIFY"
  | "MANUAL_REVIEW_REQUIRED";

export type VerificationProviderName = string;
export interface OrganisationVerificationRequest {
  country: string;
  organisationName: string;
  registrationNumber?: string;
  legalForm?: string;
}

export interface OrganisationRegistryRecord {
  organisationName: string;
  registrationNumber: string;
  legalForm?: string;
  registrationStatus?: string;
  country: string;
  registeredAddress?: string;
  dateOfRegistration?: string;
}

export interface OrganisationVerificationResult {
  status: VerificationStatus;
  provider: VerificationProviderName;
  country: string;
  checkedAt: string;
  organisationName: string;
  registrationNumber?: string;
  matchedRecord?: OrganisationRegistryRecord;
  evidenceSummary: string;
  reason?: string;
}

export interface OrganisationVerificationProvider {
  readonly name: VerificationProviderName;
  readonly supportedCountries: readonly string[];

  supports(
    request: OrganisationVerificationRequest
  ): boolean;

  verify(
    request: OrganisationVerificationRequest
  ): Promise<OrganisationVerificationResult>;
}