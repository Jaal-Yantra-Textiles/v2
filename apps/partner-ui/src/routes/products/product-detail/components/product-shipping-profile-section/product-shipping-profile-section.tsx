import { PencilSquare, ShoppingBag } from "@medusajs/icons";
import { HttpTypes } from "@medusajs/types";
import { Container, Heading } from "@medusajs/ui";
import { useTranslation } from "react-i18next";

import { SidebarLink } from "../../../../../components/common/sidebar-link/sidebar-link";
import { ActionMenu } from "../../../../../components/common/action-menu";
import { ProductDropshipSection } from "../product-dropship-section";
import { ProductMakerItemSection } from "../product-maker-item-section";

type ProductShippingProfileSectionProps = {
  product: HttpTypes.AdminProduct & {
    shipping_profile: HttpTypes.AdminShippingProfile;
  };
};

export const ProductShippingProfileSection = ({
  product,
}: ProductShippingProfileSectionProps) => {
  const { t } = useTranslation();

  const shippingProfile = product.shipping_profile;

  return (
    <>
      <Container className="p-0">
        <div className="flex flex-col gap-y-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <Heading level="h2">{t("products.shippingProfile.header")}</Heading>
          <ActionMenu
            groups={[
              {
                actions: [
                  {
                    label: t("actions.edit"),
                    to: "shipping-profile",
                    icon: <PencilSquare />,
                  },
                ],
              },
            ]}
          />
        </div>

        {shippingProfile && (
          <SidebarLink
            to={`/settings/locations/shipping-profiles/${shippingProfile.id}`}
            labelKey={shippingProfile.name}
            descriptionKey={shippingProfile.type}
            icon={<ShoppingBag />}
          />
        )}
      </Container>
      {/* #2745: right under the profile it switches. */}
      <ProductDropshipSection product={product} />
      {/* #3062: the same idea for a shop on its own server. */}
      <ProductMakerItemSection product={product} />
    </>
  );
};
