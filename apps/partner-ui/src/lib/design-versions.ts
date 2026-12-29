/** The server makes a new version only from these. */
const REVISABLE = ["Approved", "Commerce_Ready", "In_Development", "Sample_Production", "Technical_Review"]

export const canRevise = (status: string | null | undefined): boolean => !!status && REVISABLE.includes(status)
