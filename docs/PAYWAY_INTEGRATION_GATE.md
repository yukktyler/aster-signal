# ASTER SIGNAL — ABA PayWay Integration Gate

## Integration status

ABA PayWay/KHQR is **not enabled** in ASTER SIGNAL. Do not show a payment as paid, extend a membership, or grant access based on a browser redirect or a client-provided status. This document records the official integration requirements before implementation.

## Official environments

- Sandbox base: `https://checkout-sandbox.payway.com.kh/`
- Production base: `https://checkout.payway.com.kh/`
- Purchase endpoint: `POST /api/payment-gateway/v1/payments/purchase`
- Check status endpoint: `POST /api/payment-gateway/v1/payments/check-transaction-2`

PayWay requires the merchant's domain or IP to be whitelisted. Purchase requests use `multipart/form-data` and a Base64 HMAC-SHA512 hash over the documented parameter concatenation order. The API key used for the request signature must remain server-side.

## Callback verification

PayWay sends a JSON POST callback. Before accepting it:

1. Read the raw JSON body and parse it with a strict size limit.
2. Read the `X-PayWay-Hmac-SHA512` request header.
3. Sort callback object fields by key in ascending order, concatenate their values in that order (JSON-encode array/object values), and calculate Base64 HMAC-SHA512 using the merchant secret key.
4. Compare signatures in constant time. Reject missing or invalid signatures.
5. Match `tran_id`, expected amount, currency, and the locally stored pending order.
6. Verify the transaction with PayWay's Check Transaction API before marking it paid.
7. Process each transaction idempotently; duplicate callbacks must not extend membership twice.
8. Only after server-side verification should ASTER create a membership event and extend the user's entitlement.

Never trust `return_url`, a browser redirect, or a client-side success message as payment proof.

## Required merchant configuration before implementation

- Merchant ID for the selected environment.
- The active API/HMAC key required to sign purchase and status-check requests.
- Callback-signature secret/key as specified by the merchant's PayWay profile.
- Whitelisted ASTER domain/IP and a reachable HTTPS callback URL.
- Confirmed sandbox credentials and at least one completed sandbox transaction.
- Confirmed plan amounts, currency, transaction expiry, cancellation/refund behavior, and membership extension rules.

Keep every credential in encrypted Cloudflare Worker secrets. Do not commit secrets to GitHub or put them in frontend JavaScript.

## Official references

- [PayWay Purchase API](https://developer.payway.com.kh/ecommerce-checkout/purchase)
- [PayWay Check Transaction API](https://developer.payway.com.kh/ecommerce-checkout/check-transaction)
- [PayWay API endpoints and whitelisting](https://developer.payway.com.kh/api-endpoints)
- [PayWay checkout overview and callback signature verification](https://developer.payway.com.kh/ecommerce-checkout/overview)

## Release gate

Payment integration remains blocked until the required merchant credentials and whitelist are available and sandbox callbacks have been verified end-to-end. Do not enable production payment or automatic membership activation before that gate passes.
