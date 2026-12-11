import { RouteFocusModal } from "../../../components/modal/route-focus-modal"

import { CreateEnquiryForm } from "./create-enquiry-form"

/** New producer enquiry (#2856), in a route focus modal like New brief. */
const CreateEnquiryPage = () => (
  <RouteFocusModal prev="/quote-enquiries">
    <CreateEnquiryForm />
  </RouteFocusModal>
)

export const handle = { breadcrumb: () => "New enquiry" }

export default CreateEnquiryPage
