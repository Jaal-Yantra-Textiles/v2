import { MedusaService } from "@medusajs/framework/utils"
import Conversation from "./models/conversation"
import Message from "./models/message"
import PartnerWorkMessage from "./models/work-message"

class MessagingService extends MedusaService({
    MessagingConversation: Conversation,
    MessagingMessage: Message,
    PartnerWorkMessage,
}) {
    constructor() {
        super(...arguments)
    }
}

export default MessagingService
