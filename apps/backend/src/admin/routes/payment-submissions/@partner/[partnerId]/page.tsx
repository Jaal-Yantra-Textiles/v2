/**
 * One partner's orders, bills and payments as a route modal over the payment
 * submissions page (/payment-submissions/partner/:partnerId, #2775).
 *
 * The `@` prefix makes this a CHILD route rendered in the page's <Outlet />,
 * so "Who to pay" stays mounted underneath. The query string (tab, filters)
 * rides along both ways: opening keeps it, closing returns to it.
 */
import { useLocation, useParams } from "react-router-dom"

import { RouteFocusModal } from "../../../../components/modal/route-focus-modal"
import { PartnerPaymentPanel } from "../../_components/partner-payment-panel"

const PartnerPaymentModalPage = () => {
  const { partnerId } = useParams()
  const { search } = useLocation()

  return (
    <RouteFocusModal prev={`/payment-submissions${search}`}>
      <RouteFocusModal.Header />
      <RouteFocusModal.Body className="flex flex-1 flex-col overflow-y-auto px-6 py-6">
        <div className="mx-auto w-full max-w-[1200px]">
          {partnerId && <PartnerPaymentPanel partnerId={partnerId} />}
        </div>
      </RouteFocusModal.Body>
    </RouteFocusModal>
  )
}

export default PartnerPaymentModalPage
