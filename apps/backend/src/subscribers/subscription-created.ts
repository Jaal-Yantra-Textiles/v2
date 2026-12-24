import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { networkOnly } from "../lib/instance-profile"

async function subscriptionCreatedHandler({
    event: { data },
    container,
}: SubscriberArgs<{ id: string }>) {
    
}


export const config: SubscriberConfig = {
    event: "subscription.created",
  };

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(subscriptionCreatedHandler)
