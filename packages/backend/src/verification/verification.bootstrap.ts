import { registerVerificationProvider } from "./verification.service.js";
import { NigeriaCACProvider } from "./providers/cac.provider.js";
import { UKCompaniesHouseProvider } from "./providers/uk-companies-house.provider.js";

registerVerificationProvider(new NigeriaCACProvider());
registerVerificationProvider(new UKCompaniesHouseProvider());