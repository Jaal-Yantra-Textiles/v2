import { MedusaService } from "@medusajs/framework/utils"

import DesignInquiry from "./models/design-inquiry"
import DesignInquiryQuestion from "./models/design-inquiry-question"
import DesignInquiryResponse from "./models/design-inquiry-response"
import DesignInquiryAnswer from "./models/design-inquiry-answer"
import DesignInquiryFabricOffer from "./models/design-inquiry-fabric-offer"
import DesignInquiryPrice from "./models/design-inquiry-price"
import DesignSampleDecision from "./models/design-sample-decision"

class DesignInquiryService extends MedusaService({
  DesignInquiry,
  DesignInquiryQuestion,
  DesignInquiryResponse,
  DesignInquiryAnswer,
  DesignInquiryPrice,
  DesignInquiryFabricOffer,
  DesignSampleDecision,
}) {}

export default DesignInquiryService
