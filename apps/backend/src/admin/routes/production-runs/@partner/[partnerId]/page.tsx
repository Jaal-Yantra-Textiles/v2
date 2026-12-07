/**
 * One partner's designs and production runs as a route modal over the
 * production runs list (/production-runs/partner/:partnerId, #2775).
 * The query string rides along so closing returns to the same list view.
 */
import { useLocation, useParams } from "react-router-dom"

import { RouteFocusModal } from "../../../../components/modal/route-focus-modal"
import { PartnerDesignsRunsPanel } from "../../_components/partner-designs-runs-panel"

const PartnerDesignsRunsModalPage = () => {
  const { partnerId } = useParams()
  const { search } = useLocation()
  return (
    <RouteFocusModal prev={`/production-runs${search}`}>
      <RouteFocusModal.Header />
      <RouteFocusModal.Body className="flex flex-1 flex-col overflow-y-auto px-6 py-6">
        <div className="mx-auto w-full max-w-[1200px]">
          {partnerId && <PartnerDesignsRunsPanel partnerId={partnerId} />}
        </div>
      </RouteFocusModal.Body>
    </RouteFocusModal>
  )
}

export default PartnerDesignsRunsModalPage
