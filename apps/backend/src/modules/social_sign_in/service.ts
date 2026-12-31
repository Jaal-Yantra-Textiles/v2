import { MedusaService } from "@medusajs/framework/utils"

import SocialDataDeletion from "./models/social-data-deletion"
import SocialSignInAttempt from "./models/social-sign-in-attempt"

class SocialSignInService extends MedusaService({ SocialSignInAttempt, SocialDataDeletion }) {}

export default SocialSignInService
