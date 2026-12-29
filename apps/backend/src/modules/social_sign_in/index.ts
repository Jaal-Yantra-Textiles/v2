import { Module } from "@medusajs/framework/utils"
import SocialSignInService from "./service"

export const SOCIAL_SIGN_IN_MODULE = "social_sign_in"

const SocialSignInModule = Module(SOCIAL_SIGN_IN_MODULE, { service: SocialSignInService })

export { SocialSignInModule }

export default SocialSignInModule
