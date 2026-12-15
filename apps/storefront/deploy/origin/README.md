# cicilabel.com off Vercel (Frankfurt origin box)

The main store runs on the same AWS t4g.small as the shared partner storefront
(`i-001907f977605efec`, eu-central-1, Session Manager only), in its own folder,
containers and tunnel. It sits in Frankfurt because every page calls the
backend (also Frankfurt) several times while rendering.

- **Way in:** Cloudflare tunnel `jyt-shop-main` (`dcfd7eb5-…`) for
  `cicilabel.com`, `www`, `shop`, `track` and the test address
  `shop-origin.jaalyantra.com`. No inbound ports.
- **Deploys:** a merge touching `apps/storefront/**` builds and signs
  `ghcr.io/jaal-yantra-textiles/v2-storefront:latest-arm64`
  (`.github/workflows/build-storefront-arm64.yml`). The box checks every 2
  minutes (`shop-auto-deploy.timer`), verifies the signature, switches, waits for
  `/api/health`, and restores the previous image if the new one is unhealthy.
- **Secrets:** `render-env.sh` writes `.env` and the tunnel credentials from SSM
  `/jyt/sf-origin/SHOP_TUNNEL_CREDENTIALS` (eu-central-1).
- **Public build values:** repo variables `SHOP_NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`
  (the "Cici Label" key), `SHOP_NEXT_PUBLIC_STRIPE_KEY`, `SHOP_NEXT_PUBLIC_AWS_S3`.

## Commands (on the box, via Session Manager)

```bash
sudo /opt/shop/auto-deploy.sh check
sudo /opt/shop/auto-deploy.sh deploy <image-ref>
sudo /opt/shop/render-env.sh            # after a secret changes
tail -50 /opt/shop/deploy.log
```

## Rollback to Vercel

The Vercel project `v2-4g4y` is kept. In Cloudflare DNS for cicilabel.com, put
back the Vercel records (apex A `216.150.16.129` + `216.150.1.129`; `www`, `shop`,
`track` CNAME `0f68841a1c16dcd6.vercel-dns-016.com`; all DNS only).
