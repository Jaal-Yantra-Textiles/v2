import { StatusBadge } from "@medusajs/ui"

import type {
  EnquiryStatus,
  EnquirySupplierStatus,
} from "../../../hooks/api/partner-enquiries"

/** #2856 — badges shared by the enquiry list and detail. */
export const EnquiryStatusBadge = ({ status }: { status: EnquiryStatus }) => {
  if (status === "open") return <StatusBadge color="green">Open</StatusBadge>
  if (status === "cancelled") {
    return <StatusBadge color="red">Cancelled</StatusBadge>
  }
  return <StatusBadge color="grey">Closed</StatusBadge>
}

/** The supplier's own row: invited → quoted, or declined. */
export const SupplierRowBadge = ({
  status,
}: {
  status: EnquirySupplierStatus
}) => {
  if (status === "quoted") return <StatusBadge color="blue">Quoted</StatusBadge>
  if (status === "declined") {
    return <StatusBadge color="grey">Declined</StatusBadge>
  }
  return <StatusBadge color="orange">Waiting for your quote</StatusBadge>
}

/**
 * An invited supplier as the PRODUCER sees them (2026-12-20): who JYT asked,
 * and whether they have answered yet. Same three states as SupplierRowBadge,
 * worded for the buyer.
 */
export const InvitedSupplierBadge = ({
  status,
}: {
  status: EnquirySupplierStatus
}) => {
  if (status === "quoted") return <StatusBadge color="blue">Quoted</StatusBadge>
  if (status === "declined") {
    return <StatusBadge color="grey">Declined</StatusBadge>
  }
  return <StatusBadge color="orange">Waiting for a quote</StatusBadge>
}

export const QuoteStatusBadge = ({
  status,
  accepted,
}: {
  status: string
  accepted: boolean
}) => {
  if (accepted) return <StatusBadge color="blue">Accepted</StatusBadge>
  if (status === "active") return <StatusBadge color="green">Active</StatusBadge>
  if (status === "expired") return <StatusBadge color="grey">Expired</StatusBadge>
  if (status === "superseded") {
    return <StatusBadge color="orange">Superseded</StatusBadge>
  }
  if (status === "revoked") return <StatusBadge color="red">Withdrawn</StatusBadge>
  return <StatusBadge color="grey">{status}</StatusBadge>
}
